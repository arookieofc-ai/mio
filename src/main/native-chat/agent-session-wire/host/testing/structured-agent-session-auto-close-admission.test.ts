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

async function restingChatWithPersonSend(loaded: boolean): Promise<number> {
  const current = await createQueuedMessageTestRig()
  rig = current
  const sent = await current.workingSend()
  await current.settleAccepted(sent, 'person-follow-up')
  const journal = current.host.collaboratorsForTests().sessions.get(SESSION)!.journal
  const sentAt = await journal.reads.latestPersonAcceptedAt()
  if (sentAt === null) {
    throw new Error('Expected the journal to contain an accepted person send')
  }
  // A restart releases the owner even when delivery is still winding down after acceptance.
  await current.restartHostProcess()
  if (loaded) {
    await current.host.history({ sessionId: SESSION, direction: 'tail' })
  }
  expect(current.host.collaboratorsForTests().sessions.has(SESSION)).toBe(loaded)
  setStructuredAgentSessionHost(current.host)
  return sentAt
}

describe.each([{ loaded: true }, { loaded: false }])(
  'automatic chat close (loaded=$loaded)',
  ({ loaded }) => {
    it('keeps a chat open when a person send was accepted after the cut-off', async () => {
      const sentAt = await restingChatWithPersonSend(loaded)

      const outcome = await closeStructuredAgentSessionChild(SESSION, {
        admitClose: (work) => work.state === 'idle',
        keepPersonInputAfter: sentAt - 1
      })

      expect(outcome.stopped).toBe(false)
    })

    it('closes a chat when no person send came after the cut-off', async () => {
      const sentAt = await restingChatWithPersonSend(loaded)

      const outcome = await closeStructuredAgentSessionChild(SESSION, {
        admitClose: (work) => work.state === 'idle',
        keepPersonInputAfter: sentAt + 1
      })

      expect(outcome.stopped).toBe(true)
    })
  }
)
