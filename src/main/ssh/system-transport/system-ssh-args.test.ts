import { runProcess } from '@mio/process-host'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { onTestFinished } from 'vitest'
import type { SshTarget } from '../../../shared/remote-runtime/ssh/ssh-types'
import { parseSshGOutput, SSH_G_STDIO } from '../config/ssh-g-config-resolution'
import { buildSshArgs } from './system-ssh-args'
import { findSystemSsh } from './system-ssh-binary'

it('keeps ProxyJump without letting a configured RemoteCommand block the probe', async (ctx) => {
  const ssh = await findSystemSsh()
  if (!ssh) {
    return ctx.skip('OpenSSH is unavailable')
  }
  const dir = mkdtempSync(join(tmpdir(), 'mio-ssh-args-'))
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }))
  const configFile = join(dir, 'ssh_config')
  writeFileSync(
    configFile,
    'Host prod\n  ProxyJump bastion\n  RequestTTY yes\n  RemoteCommand tmux new-session -A -s work\n'
  )
  const args = await buildSshArgs(
    {
      id: 'prod',
      label: 'prod',
      source: 'ssh-config',
      configHost: 'prod',
      host: 'prod',
      port: 22,
      username: 'me'
    },
    { configFile, disableControlMaster: true }
  )
  const result = await runProcess({
    program: ssh,
    args: ['-G', ...args, 'echo MIO-SYSTEM-SSH-OK'],
    stdio: SSH_G_STDIO,
    timeoutMs: 3000
  })
  expect(result.code, result.stderr).toBe(0)
  expect(result.stdout).toMatch(/^requesttty (?:no|false)$/m)
  expect(parseSshGOutput(result.stdout).proxyJump).toBe('bastion')
})

function unclaimedAlias(host: string): SshTarget {
  return {
    id: 't1',
    label: 'lab',
    source: 'ssh-config',
    configHost: 'lab',
    host,
    port: 22,
    username: ''
  }
}

async function hostnameOverride(target: SshTarget): Promise<string | undefined> {
  const args = await buildSshArgs(target, {
    aliasClaimedByConfig: false,
    disableControlMaster: true
  })
  return args.find((arg) => arg.startsWith('Hostname='))
}

describe('unclaimed alias Hostname override', () => {
  it('escapes a literal % so ssh does not read an IPv6 zone as a token', async () => {
    expect(await hostnameOverride(unclaimedAlias('fe80::1%en0'))).toBe('Hostname=fe80::1%%en0')
  })

  it('keeps %h and %% stored unexpanded by older imports', async () => {
    expect(await hostnameOverride(unclaimedAlias('%h.corp.example.com'))).toBe(
      'Hostname=%h.corp.example.com'
    )
    expect(await hostnameOverride(unclaimedAlias('100%%.example.com'))).toBe(
      'Hostname=100%%.example.com'
    )
  })
})
