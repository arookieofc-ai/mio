import { afterEach, expect, it } from 'vitest'
import {
  AGENT_JOURNAL_THREAD_SCOPE,
  type AgentJournalMessageItem
} from '../../../../../shared/agent-session/journal/agent-session-journal-types'
import {
  agentJournalItemKey,
  agentJournalSubmissionKey
} from '../../../../../shared/agent-session/journal/agent-session-journal-item-key'
import { agentSessionFailureFact } from '../../../../../shared/agent-session/failures/agent-session-failure'
import { agentSessionFailureWords } from '../../../../../shared/agent-session/failures/agent-session-failure-words'
import { typedOnAnotherDevice } from '../../../../bots/bot-typed-in-mio'
import type { AgentSessionQueueBatch } from '../../../../../shared/agent-session/requests/agent-session-queued-message-wire'
import {
  HOST_TEST_NOW,
  HOST_TEST_SESSION as SESSION,
  HOST_TEST_THREAD as THREAD,
  hostTestMessage,
  hostTestOperationId
} from './structured-agent-session-host-test-data.test-fixture'
import {
  createQueuedMessageTestRig,
  QUEUED_RIG_CALLER,
  type QueuedMessageTestRig
} from './structured-agent-session-queued-message-rig.test-fixture'
import { eventually } from './structured-agent-session-queued-message-rig-provider.test-fixture'
import { withTestAgentSessionDatabase } from '../../../../runtime/agent-session/records/agent-session-record-store-persistence.test-fixture'
import { QueuedMessagesSendAllParams } from '../../../../../shared/rpc-contract/structured-agent-session/structured-agent-session-core-params'

let rig: QueuedMessageTestRig | undefined
afterEach(async () => {
  await rig?.dispose()
  rig = undefined
})

function journal() {
  return rig!.host.collaboratorsForTests().sessions.get(SESSION)!.journal
}

async function seedQueue(
  bodies: AgentJournalMessageItem[],
  configure?: (
    index: number
  ) => Partial<Parameters<ReturnType<typeof journal>['queuedMessages']['insert']>[0]>
) {
  const current = (rig = await createQueuedMessageTestRig())
  const opening = await current.workingSend()
  await current.settleAccepted(opening, 'opening')
  const identity = {
    provider: 'codex' as const,
    threadId: THREAD,
    turnId: 'running-turn',
    ordinal: 0
  }
  const turn = {
    kind: 'turn' as const,
    turnId: identity.turnId,
    userItemId: agentJournalSubmissionKey(opening),
    startedAt: HOST_TEST_NOW
  }
  const placement = { fence: 1, turnScope: AGENT_JOURNAL_THREAD_SCOPE }
  await journal().appendItem(identity, { ...turn, state: 'running' }, placement)
  for (const [index, body] of bodies.entries()) {
    await journal().queuedMessages.insert({
      messageId: hostTestOperationId(),
      body,
      unattended: false,
      deliveryMode: 'queue',
      ...configure?.(index)
    })
  }
  return async (outcome: 'success' | 'failure' = 'failure') => {
    await journal().appendItem(
      identity,
      { ...turn, state: 'completed', completedAt: HOST_TEST_NOW + 1, outcome },
      placement
    )
  }
}

async function snapshot(): Promise<AgentSessionQueueBatch> {
  const reply = await rig!.host.history({ sessionId: SESSION, direction: 'tail' })
  if (!reply.ok) {
    throw new Error('history refused')
  }
  const cards = reply.page.queuedMessages ?? []
  return { revision: cards[0]!.batchRevision!, messageIds: cards.map((card) => card.messageId) }
}

function sendAll(batch: AgentSessionQueueBatch, clientMessageId = hostTestOperationId()) {
  const method = 'agentSession.queuedMessagesSendAll'
  const params = QueuedMessagesSendAllParams.parse({
    envelope: {
      ...rig!.envelope({ batch }, method, clientMessageId),
      expectedRuntimeFence: rig!.store.getConversation(SESSION)!.currentFence
    },
    batch
  })
  return rig!.host.queuedMessagesSendAll(QUEUED_RIG_CALLER, params)
}

it('admits all 51 published cards once and preserves byte-for-byte text order', async () => {
  const texts = Array.from({ length: 51 }, (_, index) => `line ${index + 1}`)
  const finish = await seedQueue(texts.map(hostTestMessage))
  await finish()
  const batch = await snapshot()
  expect(batch.messageIds).toHaveLength(51)
  const clientMessageId = hostTestOperationId()
  const accepted = { ok: true, value: { clientMessageId } }
  expect(await sendAll(batch, clientMessageId)).toMatchObject({ ...accepted, replayed: false })
  await eventually(() => expect(rig!.dispatch).toHaveBeenCalledTimes(2))
  expect(rig!.dispatch.mock.calls[1]![0]).toMatchObject({
    clientMessageId,
    body: {
      blocks: [
        {
          type: 'text',
          text: texts.map((line, index) => `Queued #${index + 1}\n\n${line}`).join('\n\n---\n\n')
        }
      ]
    }
  })
  expect(await rig!.drafts()).toEqual([])
  await rig!.settleAccepted(clientMessageId, 'batch')
  expect(await sendAll(batch, clientMessageId)).toMatchObject({ ...accepted, replayed: true })
  expect(rig!.dispatch).toHaveBeenCalledTimes(2)
})

it('returns every original card after a proven rejection and leaves them available for explicit retry', async () => {
  const image = { type: 'image-ref' as const, path: '/fixture/picture.png' }
  const skill = { name: 'review', path: '/fixture/review/SKILL.md' }
  const finish = await seedQueue([
    { ...hostTestMessage(''), blocks: [image] },
    {
      ...hostTestMessage(''),
      blocks: [
        { type: 'text', text: 'check' },
        { type: 'text', text: 'this with $review' }
      ],
      typedBy: {
        by: 'device',
        deviceId: 'fixture-device',
        account: 'Jamie',
        accountId: 'fixture-account',
        own: false
      },
      skills: [skill]
    }
  ])
  await finish()
  const batch = await snapshot()
  const before = await journal().queuedMessages.list()
  rig!.dispatch.mockResolvedValueOnce({
    state: 'rejected',
    ...agentSessionFailureWords(agentSessionFailureFact('attachmentInvalid'), {
      surface: 'rejection'
    })
  })
  const id = hostTestOperationId()
  expect(await sendAll(batch, id)).toMatchObject({ ok: true })
  await eventually(async () =>
    expect(await rig!.drafts()).toEqual(
      batch.messageIds.map((messageId) => ({ messageId, state: 'returned' }))
    )
  )
  expect(rig!.dispatch.mock.calls[1]![0].body).toMatchObject({
    blocks: [
      { type: 'text', text: 'Queued #1\n\n' },
      image,
      { type: 'text', text: '\n\n---\n\nQueued #2 (from Jamie)\n\ncheck\nthis with $review' }
    ],
    skills: [skill]
  })
  const body = rig!.dispatch.mock.calls[1]![0].body
  expect(typedOnAnotherDevice({ body })).toBe(true)
  expect(await journal().queuedMessages.list()).toMatchObject(
    before.map(({ body, messageId, position }) => ({ body, messageId, position }))
  )
  expect(rig!.dispatch).toHaveBeenCalledTimes(2)
  expect(await rig!.sendNow(batch.messageIds[0]!)).toMatchObject({ ok: true })
  await eventually(() => expect(rig!.dispatch).toHaveBeenCalledTimes(3))
  expect(rig!.dispatch.mock.calls[2]![0].body.blocks).toEqual([image])
})

it('keeps provider-ambiguous batches out of the queue and never dispatches the replay', async () => {
  const finish = await seedQueue(['one', 'two'].map(hostTestMessage))
  await finish()
  rig!.dispatch.mockResolvedValueOnce({ state: 'unknown', reason: 'fixture acknowledgement lost' })
  const batch = await snapshot()
  const id = hostTestOperationId()
  expect(await sendAll(batch, id)).toMatchObject({ ok: true })
  await eventually(async () => expect((await rig!.submission(id))?.dispatchState).toBe('unknown'))
  await rig!.resume()
  expect(await rig!.drafts()).toEqual([])
  expect(await sendAll(batch, id)).toMatchObject({
    ok: true,
    replayed: true,
    value: { clientMessageId: id }
  })
  expect(rig!.dispatch).toHaveBeenCalledTimes(2)
})

it('commits one live send with its ordered sources and replays the receipt after restart', async () => {
  const finish = await seedQueue(['one', 'two'].map(hostTestMessage))
  const batch = { ...(await snapshot()), liveTurnId: 'running-turn' }
  const id = hostTestOperationId()
  const results = await Promise.all([sendAll(batch, id), sendAll(batch, id)])
  expect(results).toMatchObject([
    { ok: true, replayed: false, value: { clientMessageId: id } },
    { ok: true, replayed: true, value: { clientMessageId: id } }
  ])
  await eventually(async () => expect((await rig!.submission(id))?.handedOverAt).toBeDefined())
  expect(rig!.dispatch.mock.calls[1]![0].liveTurnId).toBe('running-turn')
  await rig!.settleAccepted(id, 'batch')
  await finish('success')
  await rig!.restartHostProcess()
  expect(await sendAll(batch, id)).toMatchObject({
    ok: true,
    replayed: true,
    value: { clientMessageId: id }
  })
  expect(await sendAll({ ...batch, liveTurnId: 'other' }, id)).toMatchObject({
    ok: false,
    refusal: { code: 'agent_session_operation_conflict' }
  })
  await withTestAgentSessionDatabase(rig!.root, (db) => {
    const sql = `SELECT json_extract(facts_json, '$.admission.batchMessageIds') AS sources,
      (SELECT count(*) FROM agent_session_operations WHERE operation_id=?) AS receipts
      FROM journal_submission_attempts WHERE message_id=?`
    expect(db.prepare(sql).all(id, id)).toEqual([
      { sources: JSON.stringify(batch.messageIds), receipts: 1 }
    ])
  })
  expect(await rig!.drafts()).toEqual([])
})

it('restores every source if the target finishes before the provider can enqueue', async () => {
  const finish = await seedQueue(['one', 'two'].map(hostTestMessage))
  const batch = { ...(await snapshot()), liveTurnId: 'running-turn' }
  const id = hostTestOperationId()
  let writes = 0
  rig!.dispatch.mockImplementationOnce(async (input) => {
    await finish('success')
    await input.admitFreshInput!(
      () => {
        writes++
        return { kind: 'sent', response: Promise.resolve() }
      },
      undefined,
      'steer'
    )
    return { state: 'admitted' }
  })
  expect(await sendAll(batch, id)).toMatchObject({ ok: true })
  await eventually(async () =>
    expect(await rig!.submission(id)).toMatchObject({
      dispatchState: 'rejected',
      rejection: { neverReachedAgent: true }
    })
  )
  expect(writes).toBe(0)
  expect(await rig!.drafts()).toEqual(
    batch.messageIds.map((messageId) => ({ messageId, state: 'returned' }))
  )
})

it('keeps a held Codex card queued until its model can be applied to a new turn', async () => {
  const finish = await seedQueue([hostTestMessage('follow-up')], () => ({
    optionsAgent: 'codex',
    options: { model: 'different-model', effort: 'high' },
    holdReason: 'provider_switch'
  }))
  const id = (await snapshot()).messageIds[0]!
  expect(await rig!.sendNow(id)).toMatchObject({
    ok: false,
    refusal: { code: 'agent_session_operation_invalid' }
  })
  expect(await journal().queuedMessages.get(id)).toMatchObject({
    state: 'waiting',
    deliveryMode: 'queue'
  })
  expect(await rig!.handoff(id)).toBeUndefined()
  await finish('success')
  await eventually(async () =>
    expect(await rig!.handoff(id)).toMatchObject({
      options: { model: 'different-model', effort: 'high' },
      handedOverAt: expect.any(Number)
    })
  )
})

it('leaves the original cards and settings when the turn or order changes', async () => {
  const finish = await seedQueue(['one', 'two'].map(hostTestMessage), () => ({
    optionsAgent: 'codex',
    options: { model: 'different-model', effort: 'high' }
  }))
  const batch = await snapshot()
  const id = hostTestOperationId()
  for (const stale of [
    { ...batch, liveTurnId: 'stale' },
    { ...batch, liveTurnId: 'running-turn', messageIds: [...batch.messageIds].toReversed() },
    { ...batch, liveTurnId: 'running-turn' }
  ]) {
    expect(await sendAll(stale, id)).toMatchObject({ ok: false })
    expect(await snapshot()).toEqual(batch)
  }
  await finish()
  expect(await sendAll(await snapshot(), id)).toMatchObject({ ok: true })
  await eventually(async () =>
    expect((await rig!.submission(id))?.options).toEqual({
      model: 'different-model',
      effort: 'high'
    })
  )
  await eventually(() => {
    expect(rig!.dispatch.mock.calls.length).toBeGreaterThanOrEqual(2)
    expect(rig!.dispatch.mock.calls[1]![0].liveTurnId).toBeUndefined()
  })
})

it('preserves foreign agent cards through explicit, batch and automatic delivery', async () => {
  const finish = await seedQueue(['one', 'two'].map(hostTestMessage), (index) =>
    index === 0 ? { targetSelection: { agent: 'claude', options: { model: 'foreign' } } } : {}
  )
  const batch = await snapshot()
  expect(await sendAll({ ...batch, liveTurnId: 'running-turn' })).toMatchObject({ ok: false })
  expect(await rig!.sendNow(batch.messageIds[0]!)).toMatchObject({ ok: false })
  await finish('success')
  expect(await sendAll(await snapshot())).toMatchObject({ ok: false })
  expect((await snapshot()).messageIds).toEqual(batch.messageIds)
  expect((await journal().queuedMessages.get(batch.messageIds[0]!))?.targetSelection).toEqual({
    agent: 'claude',
    options: { model: 'foreign' }
  })
})

it.each(['delete', 'edit', 'resume'] as const)(
  'refuses a stale snapshot after %s wins',
  async (change) => {
    const finish = await seedQueue(['one', 'two', 'three'].map(hostTestMessage))
    await finish()
    const batch = await snapshot()
    const first = batch.messageIds[0]!
    if (change === 'delete') {
      expect(await rig!.deleteQueued(first)).toMatchObject({ ok: true, value: { deleted: true } })
    } else if (change === 'edit') {
      const row = (await journal().queuedMessages.get(first))!
      expect(
        await journal().queuedMessages.update({
          messageId: first,
          expectedBodyFingerprint: row.fingerprint,
          text: 'edited'
        })
      ).toMatchObject({ status: 'updated' })
    } else {
      expect(await rig!.resume()).toMatchObject({ ok: true, value: { resumed: true } })
    }
    expect(await sendAll(batch)).toMatchObject({
      ok: false,
      refusal: { message: 'The queue changed. Check the latest messages and try again.' }
    })
  }
)

it.each([
  ['a provider hold', 'A queued message is held and must be sent on its own.'],
  ['a slash command', 'Queued slash commands must be sent on their own.'],
  ['different settings', 'Queued messages use different settings.'],
  ['separate delivery', 'A queued message must be delivered separately.'],
  ['an edit lease', 'Finish editing the queued message before sending the queue.']
])('leaves the whole backlog waiting with %s', async (scenario, message) => {
  const finish = await seedQueue(
    [hostTestMessage('one'), hostTestMessage(scenario === 'a slash command' ? '/compact' : 'two')],
    (index) =>
      index === 0
        ? {}
        : {
            ...(scenario === 'a provider hold' ? { holdReason: 'provider_switch' } : {}),
            ...(scenario === 'different settings'
              ? { options: { model: 'default', effort: 'high' } }
              : {}),
            ...(scenario === 'separate delivery'
              ? {
                  unattended: true,
                  body: {
                    ...hostTestMessage('automation delivery'),
                    origin: 'automation-run' as const
                  }
                }
              : {})
          }
  )
  await finish()
  if (scenario === 'an edit lease') {
    const row = (await journal().queuedMessages.list())[0]!
    expect(
      await journal().queuedMessages.editLeases.acquire(
        { callerKey: 'other-device', editId: 'edit-1' },
        { messageId: row.messageId, fingerprint: row.fingerprint }
      )
    ).toMatchObject({ status: 'held' })
  }
  const batch = await snapshot()
  expect(await sendAll(batch)).toMatchObject({ ok: false, refusal: { message } })
  expect((await snapshot()).messageIds).toEqual(batch.messageIds)
  expect(rig!.dispatch).toHaveBeenCalledTimes(1)
})

it('refuses the whole queue while the agent is active', async () => {
  await seedQueue(['one', 'two'].map(hostTestMessage))
  expect(await sendAll(await snapshot())).toMatchObject({
    ok: false,
    refusal: { message: 'Wait for the agent to finish before sending the queue.' }
  })
  expect(rig!.dispatch).toHaveBeenCalledTimes(1)
})

it('preserves the queue while an approval owns the input', async () => {
  await seedQueue(['one', 'two'].map(hostTestMessage))
  const turn = { provider: 'codex' as const, threadId: THREAD, turnId: 'running-turn', ordinal: 0 }
  await journal().appendItem(
    { ...turn, ordinal: 1 },
    {
      kind: 'approval',
      title: 'Run command?',
      detail: null,
      options: [{ id: 'yes', label: 'Allow' }],
      resolution: { state: 'pending', selectedOptionId: null, resolvedBy: null, resolvedAt: null }
    },
    { fence: 1, turnScope: { kind: 'turn', turnItemId: agentJournalItemKey(turn) } }
  )
  const batch = await snapshot()
  expect(await sendAll(batch)).toMatchObject({
    ok: false,
    refusal: { message: 'Answer the pending request before sending the queue.' }
  })
  expect((await snapshot()).messageIds).toEqual(batch.messageIds)
})
