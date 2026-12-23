import { expect, it, vi } from 'vitest'
import * as helpers from '../../runtime/bun-aot/desktop-aot-runtime'
import { AiVaultScannerServiceClient } from './session-scanner-service-client'
import { fakeProcess, FakeChild } from './session-scanner-service-fake-child.test-fixture'
import { AI_VAULT_SERVICE_PROTOCOL_VERSION } from './session-scanner-service-protocol'

it('keeps concurrent invalidations on the replacement scanner through a failed helper startup', async () => {
  const helper = new FakeChild()
  const node = new FakeChild()
  const enabled = vi.spyOn(helpers, 'beginDesktopHelper').mockReturnValue({
    program: 'helper',
    ready: () => undefined,
    failed: () => undefined
  })
  const client = new AiVaultScannerServiceClient({
    processFactory: ({ helperProgram }) => fakeProcess(helperProgram ? helper : node),
    init: () => ({ sessionParseCache: null, sessionSearch: null })
  })
  try {
    const first = client.invalidate(['a'])
    const second = client.invalidate(['b'])
    helper.emit('disconnect')
    helper.emit('error', new Error('late IPC error'))
    const ready = { type: 'ready', protocol: AI_VAULT_SERVICE_PROTOCOL_VERSION, pid: 10 }
    helper.emit('message', ready)
    await Promise.resolve()
    expect(node.sent.slice(1)).toEqual([])
    node.emit('message', { ...ready, pid: 11 })
    await Promise.resolve()
    expect(node.sent.slice(1)).toEqual([
      { type: 'invalidate', generation: 1, paths: ['a'] },
      { type: 'invalidate', generation: 2, paths: ['b'] }
    ])
    helper.emit('message', { type: 'invalidated', generation: 1 })
    node.emit('message', { type: 'invalidated', generation: 2 })
    expect(await Promise.race([first.then(() => 'first'), second.then(() => 'second')])).toBe(
      'second'
    )
    node.emit('message', { type: 'invalidated', generation: 1 })
    await first
  } finally {
    client.dispose()
    enabled.mockRestore()
  }
})
