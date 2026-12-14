import { afterEach, describe, expect, it } from 'vitest'
import { HOST_TEST_SESSION as SESSION } from './structured-agent-session-host-test-data.test-fixture'
import {
  createQueuedMessageTestRig,
  type QueuedMessageTestRig
} from './structured-agent-session-queued-message-rig.test-fixture'
import { setStructuredAgentSessionHost } from '../structured-agent-session-registry'
import { closeStructuredAgentSessionChild } from '../../../../runtime/agent-session/lifecycle/structured-agent-session-close'

let rig: QueuedMessageTestRig | null = null

afterEach(async () => {
  setStructuredAgentSessionHost(null)
  await rig?.dispose()
  rig = null
})

async function restingChatWithPersonSend(): Promise<{ sentAt: number; rig: QueuedMessageTestRig }> {
  const current = await createQueuedMessageTestRig()
  rig = current
  const sent = await current.workingSend()
  await current.settleAccepted(sent, 'person-follow-up')
  const journal = current.host.collaboratorsForTests().sessions.get(SESSION)!.journal
  const sentAt = await journal.reads.latestPersonAcceptedAt()
  expect(sentAt).not.toBeNull()
  return { sentAt: sentAt!, rig: current }
}

describe('automatic chat close admission', () => {
  it('keeps a loaded resting chat open when a person send was accepted after the cut-off', async () => {
    const { sentAt, rig: current } = await restingChatWithPersonSend()
    setStructuredAgentSessionHost(current.host)

    const outcome = await closeStructuredAgentSessionChild(SESSION, {
      admitClose: (work) => work.state === 'idle',
      keepPersonInputAfter: sentAt - 1
    })

    expect(outcome.stopped).toBe(false)
    expect(current.host.collaboratorsForTests().sessions.has(SESSION)).toBe(true)
  })

  it('keeps an unloaded chat open when a person send was accepted after the cut-off', async () => {
    const { sentAt, rig: current } = await restingChatWithPersonSend()
    await current.host.releaseIdleSession(SESSION, true)
    expect(current.host.collaboratorsForTests().sessions.has(SESSION)).toBe(false)
    setStructuredAgentSessionHost(current.host)

    const outcome = await closeStructuredAgentSessionChild(SESSION, {
      admitClose: (work) => work.state === 'idle',
      keepPersonInputAfter: sentAt - 1
    })

    expect(outcome.stopped).toBe(false)
  })

  it('closes an unloaded chat when no person send came after the cut-off', async () => {
    const { sentAt, rig: current } = await restingChatWithPersonSend()
    await current.host.releaseIdleSession(SESSION, true)
    expect(current.host.collaboratorsForTests().sessions.has(SESSION)).toBe(false)
    setStructuredAgentSessionHost(current.host)

    const outcome = await closeStructuredAgentSessionChild(SESSION, {
      admitClose: (work) => work.state === 'idle',
      keepPersonInputAfter: sentAt + 1
    })

    expect(outcome.stopped).toBe(true)
  })
})
