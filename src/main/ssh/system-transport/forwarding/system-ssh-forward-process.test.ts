import type { ChildProcess } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { expect, it } from 'vitest'
import {
  buildSystemSshPortForwardArgs,
  waitForSystemSshForwardStartup
} from './system-ssh-forward-process'
import { buildMuxedLocalForwardCancelArgs } from './system-ssh-muxed-forward-cancel'
import type { SshTarget } from '../../../../shared/remote-runtime/ssh/ssh-types'

const target: SshTarget = {
  id: 'target-id',
  label: 'target',
  host: 'example.com',
  port: 22,
  username: 'user'
}

it('keeps UTF-8 characters that stderr chunks split in the startup error', async () => {
  const stderr = new EventEmitter()
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: startup only listens for stderr data and the error/exit events.
  const child = Object.assign(new EventEmitter(), { stderr }) as unknown as ChildProcess
  const startup = waitForSystemSshForwardStartup(child, 1)
  for (const byte of Buffer.from('Could not resolve hostname 工作区.example: 未知')) {
    stderr.emit('data', Buffer.from([byte]))
  }
  child.emit('exit', 255)

  await expect(startup).rejects.toThrow(
    'System SSH port forward failed (exit 255): Could not resolve hostname 工作区.example: 未知'
  )
})

it('brackets bare IPv6 remote hosts in forward and cancel specifications', async () => {
  const bareIpv6 = await buildSystemSshPortForwardArgs(target, 8080, '::1', 3000)
  const bracketedIpv6 = await buildSystemSshPortForwardArgs(target, 8080, '[::1]', 3000)
  const cancel = buildMuxedLocalForwardCancelArgs('/tmp/control-%h', 8080, '::1', 3000)

  expect(bareIpv6).toContain('127.0.0.1:8080:[::1]:3000')
  expect(bracketedIpv6).toContain('127.0.0.1:8080:[::1]:3000')
  expect(cancel).toContain('127.0.0.1:8080:[::1]:3000')
})
