import { mkdir, mkdtemp, realpath, rm, stat, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { expect, it } from 'vitest'
import {
  agentExecutableStamp,
  agentModelCatalogInputStamp
} from './agent-model-catalog-input-stamp'
import { isolatedCatalogConfigDigest } from '../../codex/structured/catalog/codex-project-config-isolation'

it('invalidates the catalog stamp when the runnable CLI behind a same-named directory changes', async () => {
  const root = await mkdtemp(join(tmpdir(), 'mio-catalog-path-'))
  try {
    const command = 'fixture-agent'
    const windows = process.platform === 'win32'
    const fileName = windows ? `${command}.cmd` : command
    const firstBin = join(root, 'first')
    const secondBin = join(root, 'second')
    const executable = join(secondBin, fileName)
    await mkdir(join(firstBin, fileName), { recursive: true })
    await mkdir(secondBin)
    await writeFile(executable, windows ? '@echo v1\r\n' : '#!/bin/sh\necho v1\n', { mode: 0o755 })

    const input = { command, cwd: root, env: { PATH: [firstBin, secondBin].join(delimiter) } }
    const previous = await agentModelCatalogInputStamp(input)
    await writeFile(executable, windows ? '@echo v2-updated\r\n' : '#!/bin/sh\necho v2-updated\n')

    const updated = await agentModelCatalogInputStamp(input)
    expect(updated).not.toBe(previous)
    expect(updated).toBe(await agentModelCatalogInputStamp({ ...input, command: executable }))
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

it('retains the persisted order of package and config stamps across upgrades', async () => {
  const root = await mkdtemp(join(tmpdir(), 'mio-catalog-persisted-stamp-'))
  try {
    const executable = join(root, 'plain-cli')
    const config = join(root, 'missing-config.json')
    await writeFile(executable, Buffer.alloc(8192), { mode: 0o755 })
    const real = await realpath(executable)
    const info = await stat(real)
    const stamp = await agentModelCatalogInputStamp({
      command: executable,
      cwd: root,
      env: {},
      configFiles: [config]
    })
    expect(stamp).toBe(
      JSON.stringify([
        [real, info.ino, info.size, info.ctimeMs, info.mtimeMs],
        null,
        [],
        [[config, 'unknown']]
      ])
    )
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

it('invalidates the stamp when a wrapped binary, JS stub runtime, or owning package.json changes', async () => {
  const root = await mkdtemp(join(tmpdir(), 'mio-catalog-wrapper-'))
  try {
    const libDir = join(root, 'usr', 'lib', 'pi-coding-agent')
    const binDir = join(root, 'usr', 'bin')
    await mkdir(libDir, { recursive: true })
    await mkdir(binDir, { recursive: true })
    const wrappedBinary = join(libDir, 'pi')
    const packageJson = join(libDir, 'package.json')
    const wrapper = join(binDir, 'pi')
    await writeFile(wrappedBinary, 'binary-v1', { mode: 0o755 })
    await writeFile(packageJson, '{"version":"1.9.1"}')
    await writeFile(
      wrapper,
      `#!/bin/sh\nexport PI_SKIP_VERSION_CHECK=1\nexec "${wrappedBinary}" "$@"\n`,
      { mode: 0o755 }
    )
    const input = { command: wrapper, cwd: root, env: {} }

    const beforeUpgrade = await agentModelCatalogInputStamp(input)
    await writeFile(wrappedBinary, 'binary-v2-longer', { mode: 0o755 })
    const afterBinary = await agentModelCatalogInputStamp(input)
    expect(afterBinary).not.toBe(beforeUpgrade)

    await writeFile(packageJson, '{"version":"1.10.0"}')
    expect(await agentModelCatalogInputStamp(input)).not.toBe(afterBinary)

    const pkgRoot = join(root, 'global', 'node_modules', 'pi-coding-agent')
    const bundleDir = join(pkgRoot, 'dist', 'bundle')
    await mkdir(bundleDir, { recursive: true })
    const pkgJson = join(pkgRoot, 'package.json')
    const runtime = join(bundleDir, 'cli-runtime.js')
    await writeFile(
      join(bundleDir, 'cli.js'),
      '#!/usr/bin/env node\nimport { createRequire } from "node:module";\ncreateRequire(import.meta.url)("./cli-runtime.js");\n',
      { mode: 0o755 }
    )
    await writeFile(runtime, 'console.log("v1")')
    await writeFile(pkgJson, '{"version":"1.9.1"}')
    const shim = join(root, 'pi-shim')
    await writeFile(
      shim,
      '#!/bin/sh\nexec node "$basedir/global/node_modules/pi-coding-agent/dist/bundle/cli.js" "$@"\n',
      { mode: 0o755 }
    )
    const stubInput = { command: shim, cwd: root, env: {} }

    const beforeStubUpgrade = await agentModelCatalogInputStamp(stubInput)
    await writeFile(runtime, 'console.log("v2-with-gpt-6.3-astra")')
    expect(await agentModelCatalogInputStamp(stubInput)).not.toBe(beforeStubUpgrade)
    const afterRuntimeUpgrade = await agentModelCatalogInputStamp(stubInput)
    await writeFile(pkgJson, '{"version":"1.10.0"}')
    expect(await agentModelCatalogInputStamp(stubInput)).not.toBe(afterRuntimeUpgrade)

    const cmdShim = join(root, 'pi.cmd')
    await writeFile(
      cmdShim,
      '@ECHO off\r\nIF EXIST "%dp0%\\node.exe" (SET _prog=%dp0%\\node.exe)\r\n"%_prog%" "%dp0%\\global\\node_modules\\pi-coding-agent\\dist\\bundle\\cli.js" %*\r\n'
    )
    const beforeCmdUpgrade = await agentModelCatalogInputStamp({
      command: cmdShim,
      cwd: root,
      env: {}
    })
    const beforeExec = await agentExecutableStamp({ command: cmdShim, cwd: root, env: {} })
    await writeFile(pkgJson, '{"version":"1.10.10"}')
    expect(
      await agentModelCatalogInputStamp({
        command: cmdShim,
        cwd: root,
        env: {}
      })
    ).not.toBe(beforeCmdUpgrade)
    const afterExec = await agentExecutableStamp({ command: cmdShim, cwd: root, env: {} })
    expect([beforeExec !== null, afterExec !== null, afterExec !== beforeExec]).toEqual([
      true,
      true,
      true
    ])
    await unlink(cmdShim)
    expect(await agentExecutableStamp({ command: cmdShim, cwd: root, env: {} })).toBeNull()
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

it('keeps the stamp for Codex trust edits when stamped with the isolated config digest', async () => {
  const root = await mkdtemp(join(tmpdir(), 'mio-catalog-config-digest-'))
  try {
    const executable = join(root, 'plain-cli')
    const config = join(root, 'config.toml')
    await writeFile(executable, Buffer.alloc(8192), { mode: 0o755 })
    const input = {
      command: executable,
      cwd: root,
      env: {},
      configFiles: [config],
      configDigest: isolatedCatalogConfigDigest
    }
    await writeFile(config, 'model = "gpt-a"\n')
    const before = await agentModelCatalogInputStamp(input)
    await writeFile(config, 'model = "gpt-a"\n\n[projects."/next"]\ntrust_level = "trusted"\n')
    expect(await agentModelCatalogInputStamp(input)).toBe(before)
    await writeFile(config, 'model = "gpt-b"\n\n[projects."/next"]\ntrust_level = "trusted"\n')
    expect(await agentModelCatalogInputStamp(input)).not.toBe(before)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
