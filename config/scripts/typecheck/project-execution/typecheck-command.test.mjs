import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { defaultCheckers, resolveTypecheckCommand } from './run-typecheck-projects-in-parallel.mjs'
import { resolveTsrsTypecheckCommand, supportsTsrs } from './tsrs-typecheck-compiler.mjs'

const repoRoot = fileURLToPath(new URL('../../../../', import.meta.url))

describe('typecheck command selection', () => {
  it('enables tsrs only where the package ships a native binary', () => {
    expect(supportsTsrs('win32', 'x64')).toBe(true)
    expect(supportsTsrs('win32', 'arm64')).toBe(false)
    expect(supportsTsrs('linux', 'x64')).toBe(true)
    expect(supportsTsrs('darwin', 'arm64')).toBe(true)
  })

  it('caps Windows checkers by memory and leaves other hosts uncapped', () => {
    const memoryBytes = 15.7 * 1024 ** 3
    expect(defaultCheckers('native', { platform: 'win32', memoryBytes })).toBe(1)
    expect(defaultCheckers('tsrs', { platform: 'win32', memoryBytes })).toBe(4)
    expect(defaultCheckers('native', { platform: 'linux', memoryBytes })).toBeNull()
    expect(defaultCheckers('tsrs', { platform: 'linux', memoryBytes })).toBe(8)
    expect(defaultCheckers('tsrs', { platform: 'win32', memoryBytes: 32 * 1024 ** 3 })).toBe(8)
  })

  it('gives native and tsrs runs distinct incremental build info files', () => {
    const config = 'config/tsconfig.tc.cli.json'
    const native = resolveTypecheckCommand(config, {
      compiler: 'native',
      root: repoRoot,
      platform: 'linux',
      memoryBytes: 32 * 1024 ** 3
    })
    const tsrs = resolveTypecheckCommand(config, { compiler: 'tsrs', root: repoRoot, checkers: 4 })
    const nativeInfo = native.args[native.args.indexOf('--tsBuildInfoFile') + 1]
    const tsrsInfo = tsrs.args[tsrs.args.indexOf('--tsBuildInfoFile') + 1]
    expect(native.args).toContain('--incremental')
    expect(nativeInfo.startsWith(join(repoRoot, '.cache', 'typecheck', 'native', '7.0.2'))).toBe(
      true
    )
    expect(tsrsInfo.startsWith(join(repoRoot, '.cache', 'typecheck', 'tsrs'))).toBe(true)
    expect(nativeInfo).not.toBe(tsrsInfo)
  })

  it('caps Windows tsrs parse threads without overriding an explicit choice', () => {
    const root = mkdtempSync(join(tmpdir(), 'mio-tsrs-command-'))
    try {
      mkdirSync(join(root, 'node_modules', 'tsrs', 'bin'), { recursive: true })
      writeFileSync(
        join(root, 'node_modules', 'tsrs', 'package.json'),
        JSON.stringify({ version: '0.0.0-test', bin: { tsrs: './bin/tsrs' } })
      )
      const command = resolveTsrsTypecheckCommand('config/tsconfig.node.json', root, {
        platform: 'win32',
        env: { PATH: 'test' },
        availableParallelism: 24
      })
      expect(command.env.RAYON_NUM_THREADS).toBe('8')
      const explicit = resolveTsrsTypecheckCommand('config/tsconfig.node.json', root, {
        platform: 'win32',
        env: { PATH: 'test', RAYON_NUM_THREADS: '2' },
        availableParallelism: 24
      })
      expect(explicit.env.RAYON_NUM_THREADS).toBe('2')
      const linux = resolveTsrsTypecheckCommand('config/tsconfig.node.json', root, {
        platform: 'linux',
        env: { PATH: 'test' },
        availableParallelism: 24
      })
      expect(linux.env.RAYON_NUM_THREADS).toBeUndefined()
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})
