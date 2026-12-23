import { expect, it } from 'vitest'
import type { AgentJournalMessageItem } from '../../../../shared/agent-session/journal/agent-session-journal-types'
import { agentSessionSendBodyFingerprint } from '../../../../shared/agent-session/requests/structured-agent-session-send-mutation'
import { createCodexJournalTranslator } from '../journal/codex-structured-journal-translation'
import {
  chat,
  SESSION,
  STARTED_AT,
  THREAD,
  turn
} from './codex-thread-catch-up-contract-test-fixture'

type Chat = Awaited<ReturnType<typeof chat>>

/** Streams `turn-0` live until its reply holds `partial`, then stops listening. */
async function streamRunningTurn(c: Chat, clock: { now: number }, partial: string) {
  const body: AgentJournalMessageItem = {
    kind: 'message',
    role: 'user',
    blocks: [{ type: 'text', text: 'ask 0' }]
  }
  const clientMessageId = 'send-0'
  await c.journal.appendSubmission({
    clientMessageId,
    body,
    payloadFingerprint: agentSessionSendBodyFingerprint(SESSION, body),
    fence: 1,
    handoverRecorded: true
  })
  const translator = createCodexJournalTranslator({
    sink: c.deferred.sink,
    sessionId: SESSION,
    primaryThreadId: () => THREAD,
    now: () => clock.now
  })
  const send = (method: string, params: Record<string, unknown>) =>
    translator.handle({
      type: 'notification',
      sessionId: SESSION,
      threadId: THREAD,
      method,
      params: { threadId: THREAD, ...params }
    })
  const turnId = 'turn-0'
  send('turn/started', { turn: { id: turnId, status: 'inProgress', startedAt: STARTED_AT } })
  const prompt = { type: 'userMessage', id: 'u-0', clientId: clientMessageId, content: body.blocks }
  send('item/started', { turnId, item: prompt })
  send('item/completed', { turnId, item: prompt })
  await c.journal.resolveDispatch({
    clientMessageId,
    fence: 1,
    state: 'accepted',
    providerIdentity: { provider: 'codex', threadId: THREAD, turnId, ordinal: 0 }
  })
  const reply = { type: 'agentMessage', id: 'a-0', text: '' }
  send('item/started', { turnId, item: reply })
  send('item/agentMessage/delta', { turnId, itemId: reply.id, delta: partial })
  translator.flush()
  await c.deferred.drained()
  translator.dispose()
  return { prompt, reply }
}

it('settles a streamed running reply only from a terminal Codex history turn', async () => {
  const clock = { now: STARTED_AT * 1000 + 125 }
  const c = await chat(clock)
  const { prompt, reply } = await streamRunningTurn(c, clock, 'answer so')
  clock.now += 60_000

  // Codex reports completion on the turn without a timestamp on the message, and the running
  // row's start is Mio's receipt time, which must not block settling it.
  const completed = { ...turn(0), items: [prompt, { ...reply, text: 'answer 0' }] }
  await c.open([completed])
  await c.reopen()
  await c.open([completed])
  expect(await c.texts()).toEqual(['user:ask 0', 'assistant:answer 0'])
})
