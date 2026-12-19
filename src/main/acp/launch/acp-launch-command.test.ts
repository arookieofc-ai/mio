import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { findHostProgram, resolveAcpLaunchCommand } from './acp-launch-command'
import { acpLaunchSpecFor } from './acp-launch-registry'

describe('findHostProgram', () => {
  it('keeps /mnt/<drive> paths on native Linux', async () => {
    const found = await findHostProgram('agy', { PATH: '/mnt/d/tools/bin:/usr/bin' }, [], {
      guestWindowsDriveMounts: [],
      isWslGuest: false,
      resolveCommand: async (_cmd, opts) => {
        const dirs = (opts?.pathEnv ?? '').split(':')
        return dirs.includes('/mnt/d/tools/bin') ? '/mnt/d/tools/bin/agy' : 'agy'
      }
    })
    expect(found).toBe('/mnt/d/tools/bin/agy')
  })

  it('skips Windows drive mounts in WSL and falls through to a Linux binary', async () => {
    const found = await findHostProgram(
      'agy',
      { PATH: '/mnt/c/Users/dev/bin:/usr/local/bin', WSL_DISTRO_NAME: 'Ubuntu' },
      [],
      {
        guestWindowsDriveMounts: ['/mnt/c'],
        isWslGuest: true,
        resolveCommand: async (_cmd, opts) => {
          const dirs = (opts?.pathEnv ?? '').split(':')
          if (dirs.includes('/mnt/c/Users/dev/bin')) {
            return '/mnt/c/Users/dev/bin/agy'
          }
          return dirs.includes('/usr/local/bin') ? '/usr/local/bin/agy' : 'agy'
        }
      }
    )
    expect(found).toBe('/usr/local/bin/agy')
  })

  it('rejects a /mnt/<drive> binary in a WSL guest without mount metadata', async () => {
    const found = await findHostProgram(
      'agy',
      { PATH: '/mnt/c/Users/dev/bin', WSL_DISTRO_NAME: 'Ubuntu' },
      [],
      {
        guestWindowsDriveMounts: [],
        isWslGuest: true,
        resolveCommand: async () => '/mnt/c/Users/dev/bin/agy'
      }
    )
    expect(found).toBeNull()
  })
})

describe('OpenCode Command override resolution', () => {
  // OpenCode 2's `acp` refuses `--standalone`, which its terminal Command carries.
  it.each(['opencode', 'opencode2'])('drops --standalone before %s acp', async (agent) => {
    const dir = mkdtempSync(join(tmpdir(), 'acp-opencode-override-'))
    try {
      const program = join(dir, process.platform === 'win32' ? `${agent}.cmd` : agent)
      writeFileSync(program, process.platform === 'win32' ? '@echo off\r\n' : '#!/bin/sh\n')
      chmodSync(program, 0o755)
      const spec = acpLaunchSpecFor(agent)
      if (!spec) {
        throw new Error(`no ACP launch spec for ${agent}`)
      }
      const env = { HOME: dir, USERPROFILE: dir, PATH: join(dir, 'empty-bin') }
      const settings = { agentCmdOverrides: { [agent]: `"${program}" --print-logs --standalone` } }
      const options = { commandSettings: settings, dataDirectory: null }
      const args = spec.args({ fullAccess: false, pluginDirs: [] })

      const resolved = await resolveAcpLaunchCommand(spec, env, options)
      expect(resolved.command).toBe(program)
      expect([...resolved.prefixArgs, ...args]).toEqual(['--print-logs', 'acp'])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
