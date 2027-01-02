import { expect, it, vi } from 'vitest'
import type { RuntimeRpcSubscriptionHandlers } from '@/runtime/rpc/subscriptions/runtime-rpc-subscribe'
import * as availability from './host-structured-agent-availability'

const streams = vi.hoisted((): RuntimeRpcSubscriptionHandlers[] => [])
vi.mock('../../rpc/subscriptions/runtime-rpc-subscribe', () => ({
  subscribeRuntimeRpc: async (
    _target: unknown,
    _method: string,
    _params: unknown,
    handlers: RuntimeRpcSubscriptionHandlers
  ) => {
    streams.push(handlers)
    return { unsubscribe() {} }
  }
}))

it('settles a disconnect before the first frame and ignores late frames from a replaced stream', async () => {
  const owner = {
    target: { kind: 'local' as const },
    executionHostId: 'local',
    runtimeId: null,
    pairingRevision: undefined
  }
  const read = () => availability.readHostStructuredAgentAvailability('local', null, undefined)
  const releaseFirst = availability.acquireHostStructuredAgentAvailability(owner)
  const firstHandlers = streams[0]!
  expect(read()).toEqual({ state: 'pending' })

  firstHandlers.onClose()
  expect(read()).toEqual({ state: 'unavailable' })
  await availability.firstHostStructuredAgentAvailability(owner)

  const releaseSecond = availability.acquireHostStructuredAgentAvailability(owner)
  const secondHandlers = streams[1]!
  secondHandlers.onEvent({ type: 'availability', agents: [{ agent: 'codex', state: 'available' }] })
  const received = read()
  expect(received.state === 'received' && received.byAgent.has('codex')).toBe(true)

  firstHandlers.onEvent({ type: 'availability', agents: [] })
  secondHandlers.onError(new Error('dropped after snapshot'))
  expect(read()).toBe(received)

  releaseFirst()
  releaseSecond()
})
