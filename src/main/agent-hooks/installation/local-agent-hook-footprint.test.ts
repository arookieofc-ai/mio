import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import * as reader from '../../../shared/file-content/node-bounded-file-reader'
import { readLocalAgentHookFootprint } from './local-agent-hook-footprint'

it('finds a first backup created between listing and opening an agent configuration', async () => {
  const homeDir = await mkdtemp(join(tmpdir(), 'mio-hook-rotation-'))
  const folder = join(homeDir, '.kiro', 'agents')
  const path = join(folder, 'custom.json')
  const read = reader.readNodeFileWithinLimit
  const probe = vi
    .spyOn(reader, 'readNodeFileWithinLimit')
    .mockImplementation(async (file, ...args) => {
      if (file === path) {
        await rename(path, `${path}.bak`)
        await writeFile(path, '{}')
      }
      return read(file, ...args)
    })
  try {
    await mkdir(folder, { recursive: true })
    await writeFile(
      path,
      '{"hooks":[{"name":"mio-agent-status-SessionStart","action":{"command":"echo ok"}}]}'
    )
    const env = { HOME: homeDir, USERPROFILE: homeDir, SHELL: '/bin/zsh' }
    expect(await readLocalAgentHookFootprint({ homeDir, env, platform: 'linux' })).toBe('present')
    expect(await readFile(path, 'utf8')).toBe('{}')
  } finally {
    probe.mockRestore()
    await rm(homeDir, { recursive: true, force: true })
  }
})

it('distinguishes a clean profile from unreadable hooks and preserves a managed backup', async () => {
  const homeDir = await mkdtemp(join(tmpdir(), 'mio-hook-profile-'))
  const env = {
    HOME: homeDir,
    USERPROFILE: homeDir,
    APPDATA: join(homeDir, 'AppData', 'Roaming'),
    LOCALAPPDATA: join(homeDir, 'AppData', 'Local'),
    SHELL: '/bin/zsh'
  }
  const read = () => readLocalAgentHookFootprint({ homeDir, env })
  try {
    const folder = join(homeDir, '.claude')
    await mkdir(folder)
    const settings = join(folder, 'settings.json')
    await writeFile(settings, '{"theme":"dark"}')
    expect(await read()).toBe('absent')
    expect(
      await readLocalAgentHookFootprint({ homeDir, env: { ...env, JCODE_HOME: '../outside' } })
    ).toBe('unknown')

    const damaged = Buffer.from([0x7b, 0xff, 0xfe])
    await writeFile(settings, damaged)
    expect(await read()).toBe('unknown')
    await writeFile(settings, Buffer.alloc(1024 * 1024 + 1, 0x20))
    expect(await read()).toBe('unknown')

    const script = Buffer.from('/bin/sh ~/.mio/agent-hooks/claude-hook.sh', 'utf16le')
    const command = `powershell -EncodedCommand ${script.toString('base64')}`
    const backup = JSON.stringify({ hooks: { Stop: [{ command }] } })
    await writeFile(settings, damaged)
    await writeFile(`${settings}.bak`, backup)
    expect(await read()).toBe('present')
    expect(await readFile(settings)).toEqual(damaged)
    expect(await readFile(`${settings}.bak`, 'utf8')).toBe(backup)
  } finally {
    await rm(homeDir, { recursive: true, force: true })
  }
})
