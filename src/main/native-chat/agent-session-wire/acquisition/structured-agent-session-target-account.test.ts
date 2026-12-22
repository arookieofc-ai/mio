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
  hostTestOperationId
} from '../host/testing/structured-agent-session-host-test-data.test-fixture'
import { eventually } from '../host/testing/structured-agent-session-queued-message-rig-provider.test-fixture'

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
