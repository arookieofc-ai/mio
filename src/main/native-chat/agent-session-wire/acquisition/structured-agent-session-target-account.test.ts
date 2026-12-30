import { expect, it } from 'vitest'
import { launchAccountFencedError } from '../providers/structured-agent-session-adapter-errors'
import {
  createQueuedMessageTestRig,
  QUEUED_RIG_CALLER
} from '../host/testing/structured-agent-session-queued-message-rig.test-fixture'
import {
  HOST_TEST_SESSION as SESSION,
  HOST_TEST_LOCATION,
  HOST_TEST_THREAD,
  hostTestAttachParams,
  hostTestMessage,
  hostTestOperationId
} from '../host/testing/structured-agent-session-host-test-data.test-fixture'
import { attachParamsForRecord } from '../host/structured-agent-session-conversation-open'
import { eventually } from '../host/testing/structured-agent-session-queued-message-rig-provider.test-fixture'
import { agentSessionMessagePayload } from '../../../../shared/agent-session/requests/structured-agent-session-send-mutation'

const CLAUDE_ATTACH = {
  provider: 'claude',
  agent: 'claude',
  accountHome: { variable: 'CLAUDE_CONFIG_DIR', path: '/private-fixture/claude' },
  providerHandle: { kind: 'claude', sessionId: HOST_TEST_THREAD, leafUuid: null }
} as const

/** Stop the child and return attach params aimed at the session's current fence. */
async function stopAndReattach(
  rig: Awaited<ReturnType<typeof createQueuedMessageTestRig>>,
  overrides: Parameters<typeof hostTestAttachParams>[1] = {}
) {
  const { host, store } = rig
  const { sessions, lifetime } = host.collaboratorsForTests()
  await eventually(() => expect(sessions.get(SESSION)?.child?.phase).toBe('ready'))
  await host.serialize(SESSION, () =>
    lifetime.stopAgent(SESSION, { cause: 'evict', resting: true })
  )
  const fence = store.requireWritableRecord(SESSION).lease.runtimeFence
  return hostTestAttachParams(fence, overrides)
}

it.each([true, false])(
  'grants a new writer only while the selected login still verifies (%s)',
  async (valid) => {
    const rig = await createQueuedMessageTestRig()
    try {
      const {
        deps: { adapter },
        sessions
      } = rig.host.collaboratorsForTests()
      await eventually(() => expect(sessions.get(SESSION)?.child?.phase).toBe('ready'))
      const acquire = adapter.acquire.bind(adapter)
      adapter.supportsTargetAccount = (agent) => agent === 'codex'
      adapter.acquire = async (input) => ({
        ...(await acquire(input)),
        accountHome: { variable: 'CODEX_HOME', path: '/private-fixture/work' },
        accountKey: 'work',
        verifyTargetAccount: async () => {
          if (!valid) {
            throw launchAccountFencedError()
          }
        }
      })
      const sessionId = 'new-account-session'
      const params = hostTestAttachParams(null, {
        envelope: {
          sessionId,
          clientOperationId: hostTestOperationId(),
          expectedRuntimeFence: null,
          payloadFingerprint: ''
        },
        location: { ...HOST_TEST_LOCATION, workspaceId: 'workspace-account' },
        providerHandle: { kind: 'codex', threadId: '019fd532-7c11-7a90-b6de-4e1a2c3d5f61' }
      })
      const result = await rig.host.attach(QUEUED_RIG_CALLER, params, {
        targetAccount: { accountId: 'work', current: () => true }
      })
      if (valid) {
        expect(result).toMatchObject({ ok: true })
        const record = rig.store.requireWritableRecord(sessionId)
        expect(record.launchedAccount).toMatchObject({
          accountId: 'work',
          accountHome: { variable: 'CODEX_HOME', path: '/private-fixture/work' }
        })
        expect(record.lease.claimStatus).toBe('live')
        await eventually(() => expect(sessions.get(sessionId)?.child?.phase).toBe('ready'))
      } else {
        expect(result).toMatchObject({
          ok: false,
          refusal: { details: { reason: 'accountSwitchInProgress' } }
        })
        const failed = rig.store.getRecord(sessionId)
        expect(failed?.lease.ownerProcess ?? null).toBeNull()
        expect(failed?.launchedAccount).toBeUndefined()
      }
    } finally {
      await rig.dispose()
    }
  }
)

it('refuses a bound start before another process runs, when the provider cannot prove it', async () => {
  const rig = await createQueuedMessageTestRig({ restartable: true })
  try {
    const params = await stopAndReattach(rig)
    const result = await rig.host.attach(QUEUED_RIG_CALLER, params, {
      targetAccount: { accountId: 'other', current: () => true }
    })
    expect(result).toMatchObject({
      ok: false,
      refusal: { details: { reason: 'accountSwitchInProgress' } }
    })
    expect(rig.store.requireWritableRecord(SESSION).lease.ownerProcess).toBeNull()
  } finally {
    await rig.dispose()
  }
})

it('refuses a named Claude start whose adapter cannot prove the account', async () => {
  const rig = await createQueuedMessageTestRig({ agent: 'claude', restartable: true })
  try {
    const params = await stopAndReattach(rig, CLAUDE_ATTACH)
    const result = await rig.host.attach(QUEUED_RIG_CALLER, params, {
      targetAccount: { accountId: 'b', current: () => true }
    })
    expect(result).toMatchObject({
      ok: false,
      refusal: { details: { reason: 'accountSwitchInProgress' } }
    })
    expect(rig.store.requireWritableRecord(SESSION).lease.ownerProcess).toBeNull()
  } finally {
    await rig.dispose()
  }
})

it('refuses a params-declared account without a bound target proving it', async () => {
  const rig = await createQueuedMessageTestRig({ restartable: true })
  try {
    const params = await stopAndReattach(rig, { account: { accountId: 'b' } })
    const result = await rig.host.attach(QUEUED_RIG_CALLER, params)
    expect(result).toMatchObject({
      ok: false,
      refusal: { details: { reason: 'accountSwitchInProgress' } }
    })
    expect(rig.starts).toHaveBeenCalledTimes(1)
    expect(rig.store.requireWritableRecord(SESSION).lease.ownerProcess).toBeNull()
  } finally {
    await rig.dispose()
  }
})

it('refuses a params-declared account the bound target does not name', async () => {
  const rig = await createQueuedMessageTestRig({ restartable: true })
  try {
    const params = await stopAndReattach(rig, { account: { accountId: 'b' } })
    const result = await rig.host.attach(QUEUED_RIG_CALLER, params, {
      targetAccount: { accountId: 'c', current: () => true }
    })
    expect(result).toMatchObject({
      ok: false,
      refusal: { details: { reason: 'accountSwitchInProgress' } }
    })
    expect(rig.starts).toHaveBeenCalledTimes(1)
  } finally {
    await rig.dispose()
  }
})

it('refuses a malformed declared account before reserving', async () => {
  const rig = await createQueuedMessageTestRig({ restartable: true })
  try {
    const params = await stopAndReattach(rig, {
      account: { accountId: 'x'.repeat(300) }
    })
    const result = await rig.host.attach(QUEUED_RIG_CALLER, params)
    expect(result).toMatchObject({
      ok: false,
      refusal: { code: 'agent_session_operation_invalid' }
    })
    expect(rig.starts).toHaveBeenCalledTimes(1)
  } finally {
    await rig.dispose()
  }
})

function sendWithAccount(
  rig: Awaited<ReturnType<typeof createQueuedMessageTestRig>>,
  account: { accountId: string | null },
  fence: number
) {
  const body = hostTestMessage('move me')
  const fields = { body: agentSessionMessagePayload(body), account }
  const sent = rig.envelope(fields, 'agentSession.send', hostTestOperationId())
  return rig.host.send(QUEUED_RIG_CALLER, {
    envelope: { ...sent, expectedRuntimeFence: fence },
    ...fields,
    body,
    userSend: true as const,
    account
  })
}

it('refuses a send that names an account while a child owns the chat', async () => {
  const rig = await createQueuedMessageTestRig({ restartable: true })
  try {
    const { host } = rig
    const { sessions } = host.collaboratorsForTests()
    await eventually(() => expect(sessions.get(SESSION)?.child?.phase).toBe('ready'))
    const result = await sendWithAccount(rig, { accountId: 'b' }, 1)
    expect(result).toMatchObject({
      ok: false,
      refusal: { code: 'agent_session_ownership_unknown' }
    })
    expect(rig.store.requireWritableRecord(SESSION).pendingAccountMove).toBeUndefined()
  } finally {
    await rig.dispose()
  }
})

it('refuses a send naming an account on a released chat with no proven one', async () => {
  const rig = await createQueuedMessageTestRig({ restartable: true })
  try {
    const { host, store } = rig
    const { sessions, lifetime } = host.collaboratorsForTests()
    await eventually(() => expect(sessions.get(SESSION)?.child?.phase).toBe('ready'))
    await host.serialize(SESSION, () =>
      lifetime.stopAgent(SESSION, { cause: 'evict', resting: true })
    )
    const result = await sendWithAccount(rig, { accountId: 'b' }, 2)
    expect(result).toMatchObject({
      ok: false,
      refusal: { code: 'agent_session_ownership_unknown' }
    })
    expect(store.requireWritableRecord(SESSION).pendingAccountMove).toBeUndefined()
  } finally {
    await rig.dispose()
  }
})

it('refuses a replay that carries a named-account target', async () => {
  const rig = await createQueuedMessageTestRig({ restartable: true })
  try {
    const { host } = rig
    const params = await stopAndReattach(rig)
    expect(await host.attach(QUEUED_RIG_CALLER, params)).toMatchObject({ ok: true })
    const owner = rig.store.requireWritableRecord(SESSION).lease
    const result = await host.attach(QUEUED_RIG_CALLER, params, {
      targetAccount: { accountId: 'other', current: () => true }
    })
    expect(result).toMatchObject({
      ok: false,
      refusal: { details: { reason: 'accountSwitchInProgress' } }
    })
    expect(rig.store.requireWritableRecord(SESSION).lease).toEqual(owner)
  } finally {
    await rig.dispose()
  }
})

it.each(['work', null])(
  'retains the explicit choice %s until the first launch without fabricating proof',
  async (accountId) => {
    const rig = await createQueuedMessageTestRig()
    try {
      const sessionId = 'fresh-account-session'
      const params = hostTestAttachParams(null, {
        envelope: {
          sessionId,
          clientOperationId: hostTestOperationId(),
          expectedRuntimeFence: null,
          payloadFingerprint: ''
        },
        location: { ...HOST_TEST_LOCATION, workspaceId: 'workspace-account' },
        providerHandle: undefined,
        account: { accountId }
      })
      const result = await rig.host.create(QUEUED_RIG_CALLER, params)
      expect(result).toMatchObject({ ok: true })
      const record = rig.store.requireWritableRecord(sessionId)
      expect(record.launchedAccount).toBeUndefined()
      expect(
        attachParamsForRecord(record, {
          clientOperationId: hostTestOperationId(),
          expectedRuntimeFence: record.lease.runtimeFence
        }).account
      ).toEqual({ accountId })
    } finally {
      await rig.dispose()
    }
  }
)

it('refuses a create naming an account on a WSL host', async () => {
  const rig = await createQueuedMessageTestRig({ restartable: true })
  try {
    const params = hostTestAttachParams(null, {
      envelope: {
        sessionId: 'session-beta',
        clientOperationId: hostTestOperationId(),
        expectedRuntimeFence: null,
        payloadFingerprint: ''
      },
      location: { ...HOST_TEST_LOCATION, wslDistro: 'Ubuntu' },
      providerHandle: undefined,
      account: { accountId: 'b' }
    })
    const result = await rig.host.create(QUEUED_RIG_CALLER, params)
    expect(result).toMatchObject({
      ok: false,
      refusal: {
        code: 'structured_agent_session_unsupported',
        details: { reason: 'hostUnsupported' }
      }
    })
  } finally {
    await rig.dispose()
  }
})
