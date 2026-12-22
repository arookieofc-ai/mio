import { expect, it, vi } from 'vitest'
import { parseAgentSessionOperationTimestamp } from '../../../../shared/agent-session/lifecycle/operations/agent-session-host-authority'
import {
  HOST_TEST_NOW,
  HOST_TEST_SESSION as SESSION
} from '../host/testing/structured-agent-session-host-test-data.test-fixture'
import { createQueuedMessageTestRig } from '../host/testing/structured-agent-session-queued-message-rig.test-fixture'
import { eventually } from '../host/testing/structured-agent-session-queued-message-rig-provider.test-fixture'
import { getStructuredSessionLoopManager } from './structured-agent-session-loop-wiring'

it('defers a due loop until the last subagent settles even with a command still running', async () => {
  let now = HOST_TEST_NOW
  const rig = await createQueuedMessageTestRig({ now: () => now })
  const manager = getStructuredSessionLoopManager(rig.host)
  const handle = (id: string) => ({ idKind: 'task_id' as const, id })
  const loop = () => manager.list(SESSION)[0]
  try {
    rig.host.publishChildWorkEvidence(
      SESSION,
      ['first', 'second', 'shell'].map((id) => ({
        type: 'live',
        observedAt: now,
        child: {
          handle: handle(id),
          kind: id === 'shell' ? 'command' : 'agent',
          residency: 'background',
          state: 'working',
          stoppable: true
        }
      }))
    )
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    manager.execute(SESSION, { action: 'create', intervalMs: 1_000, prompt: 'continue' })
    now += 1_000
    await vi.advanceTimersByTimeAsync(1_000)
    vi.useRealTimers()
    expect(loop()).toMatchObject({ pendingWhileBusy: true, runCount: 0, lastTriggeredAt: null })

    const finish = (id: string) =>
      rig.host.publishChildWorkEvidence(SESSION, [
        { type: 'ended', observedAt: now, handle: handle(id), outcome: 'succeeded' }
      ])
    finish('first')
    expect(loop()?.pendingWhileBusy).toBe(true)
    finish('second')
    await eventually(() =>
      expect(loop()).toMatchObject({ pendingWhileBusy: false, runCount: 1, lastTriggeredAt: now })
    )
    const history = await rig.host.history({ sessionId: SESSION, direction: 'tail' })
    if (!history.ok) {
      throw new Error('history refused')
    }
    expect(history.page.submissions).toHaveLength(1)
    const operationId = history.page.submissions[0]!.clientMessageId
    expect(parseAgentSessionOperationTimestamp(operationId)).toBe(now)
  } finally {
    manager.dispose()
    vi.useRealTimers()
    await rig.dispose()
  }
})
