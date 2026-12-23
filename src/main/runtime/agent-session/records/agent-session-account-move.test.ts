import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, onTestFinished } from 'vitest'
import type { AgentSessionRecord } from '../../../../shared/agent-session/lifecycle/agent-session-record'
import { claudeProviderHandle } from '../../../../shared/agent-session/lifecycle/provider-handles/agent-session-provider-handle-encoding'
import {
  HOST_TEST_NOW as NOW,
  HOST_TEST_SESSION as sessionId,
  HOST_TEST_LOCATION as location,
  hostTestOperationId as operationId
} from '../../../native-chat/agent-session-wire/host/testing/structured-agent-session-host-test-data.test-fixture'
import { commitAccountMove, sessionAccountForDisplay } from './agent-session-account-move'
import {
  closeTestAgentSessionRecordStores,
  openTestAgentSessionRecordStore
} from './agent-session-record-store-test-harness'

it('commits moves only against the released proof and carries them across reattachment until a fresh start', async () => {
  const root = await mkdtemp(join(tmpdir(), 'mio-account-move-'))
  onTestFinished(async () => {
    await closeTestAgentSessionRecordStores()
    await rm(root, { recursive: true, force: true })
  })
  let store = await openTestAgentSessionRecordStore(root)
  const accountHome = { variable: 'CLAUDE_CONFIG_DIR', path: '/home/dev/.claude-work' }
  const process = { hostId: 'local', pid: 4242, processStartTimeMs: NOW, spawnToken: 'spawn-a' }
  const reserve = (expectedFence: number | null) =>
    store.reserveOwner({
      sessionId,
      location,
      provider: 'claude',
      accountHome,
      expectedFence,
      spawnToken: process.spawnToken,
      claimKeyId: 'key-1',
      handoffOperationId: null,
      probe: { outcome: 'reservation-unused' },
      operation: { callerKey: 'client-1', operationId: operationId(), fingerprint: 'fp-1' },
      now: NOW
    })
  await reserve(null)
  await store.commitProcessIdentity({ sessionId, fence: 1, process, now: NOW })
  const live = await store.proveOwner({
    sessionId,
    fence: 1,
    link: {
      linkId: 'link-1',
      handle: claudeProviderHandle('provider-session-1', 'leaf-1'),
      origin: 'created',
      mintedAtFence: 1,
      observedAt: NOW
    },
    launchedAccountHome: accountHome,
    launchedAccountId: 'a',
    now: NOW
  })
  const assign = (expected: AgentSessionRecord, accountId: string | null) =>
    commitAccountMove(store, expected, { accountId }, () => {})
  expect(sessionAccountForDisplay(live)).toEqual({ accountId: 'a' })
  await expect(assign(live, 'b')).rejects.toThrow('agent_session_ownership_unknown')
  const released = await store.evictProvenDeadOwner({
    sessionId,
    expectedFence: 1,
    probe: { outcome: 'pid-absent' },
    now: NOW
  })
  expect(await assign(released, 'b')).toEqual({ accountId: 'b', launchFence: 1 })
  const first = store.requireWritableRecord(sessionId)
  expect(sessionAccountForDisplay(first)).toEqual({ accountId: 'b' })
  await assign(first, null)
  await expect(commitAccountMove(store, first, null, () => {})).rejects.toThrow(
    'agent_session_ownership_unknown'
  )
  const operation = { callerKey: 'client-1', operationId: operationId() }
  await store.admitOperation({ ...operation, fingerprint: 'clear', now: NOW })
  await store.commitOperationReceipt(
    store.conversationReceipts.clear(
      () => ({
        sessionId,
        fence: 2,
        now: NOW,
        command: {
          ...operation,
          command: 'clear',
          state: 'completed',
          phase: 'committed',
          runtimeFence: 2
        }
      }),
      operation
    )
  )
  await closeTestAgentSessionRecordStores()
  store = await openTestAgentSessionRecordStore(root)
  const cleared = store.requireWritableRecord(sessionId)
  expect(sessionAccountForDisplay(cleared)).toEqual({ accountId: null })
  expect(cleared).toMatchObject({
    accountHome,
    providerHandleChain: [],
    launchedAccount: { fence: 1, accountId: 'a' },
    pendingAccountMove: { accountId: null, launchFence: 1 }
  })
  const reserved = await reserve(2)
  const fence = reserved.record.lease.runtimeFence
  await expect(assign(cleared, 'b')).rejects.toThrow('agent_session_ownership_unknown')
  await expect(
    store.proveOwner({
      sessionId,
      fence,
      launchedAccountHome: accountHome,
      launchedAccountId: 'a',
      now: NOW
    })
  ).rejects.toThrow()
  expect(store.requireWritableRecord(sessionId).pendingAccountMove).toEqual({
    accountId: null,
    launchFence: 1
  })
  await store.commitProcessIdentity({ sessionId, fence, process, now: NOW })
  const kept = await store.proveOwner({
    sessionId,
    fence,
    reattached: true,
    now: NOW
  })
  expect(kept.launchedAccount?.fence).toBe(fence)
  expect(kept.pendingAccountMove).toEqual({ accountId: null, launchFence: fence })
  const evicted = await store.evictProvenDeadOwner({
    sessionId,
    expectedFence: fence,
    probe: { outcome: 'pid-absent' },
    now: NOW
  })
  const fresh = (await reserve(evicted.lease.runtimeFence)).record.lease.runtimeFence
  await store.commitProcessIdentity({ sessionId, fence: fresh, process, now: NOW })
  const proved = await store.proveOwner({
    sessionId,
    fence: fresh,
    launchedAccountHome: accountHome,
    now: NOW
  })
  expect(proved.pendingAccountMove).toBeUndefined()
  expect(proved.selectedAccountId).toBeNull()
  expect(proved.launchedAccount?.accountId).toBeUndefined()
})
