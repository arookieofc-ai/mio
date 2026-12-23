import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, onTestFinished } from 'vitest'
import { claudeProviderHandle } from '../../../../shared/agent-session/lifecycle/provider-handles/agent-session-provider-handle-encoding'
import {
  HOST_TEST_NOW as NOW,
  HOST_TEST_SESSION as sessionId,
  HOST_TEST_LOCATION as location,
  hostTestOperationId as operationId
} from '../host/testing/structured-agent-session-host-test-data.test-fixture'
import {
  closeTestAgentSessionRecordStores,
  openTestAgentSessionRecordStore
} from '../../../runtime/agent-session/records/agent-session-record-store-test-harness'
import { applySendAccountMove } from './structured-agent-session-send-account-move'

it('restores the account route a refused send found, or clears the one it committed', async () => {
  const root = await mkdtemp(join(tmpdir(), 'mio-send-account-move-'))
  onTestFinished(async () => {
    await closeTestAgentSessionRecordStores()
    await rm(root, { recursive: true, force: true })
  })
  const store = await openTestAgentSessionRecordStore(root)
  const accountHome = { variable: 'CLAUDE_CONFIG_DIR', path: '/home/dev/.claude-work' }
  await store.reserveOwner({
    sessionId,
    location,
    provider: 'claude',
    accountHome,
    expectedFence: null,
    spawnToken: 'spawn-a',
    claimKeyId: 'key-1',
    handoffOperationId: null,
    probe: { outcome: 'reservation-unused' },
    operation: { callerKey: 'client-1', operationId: operationId(), fingerprint: 'fp-1' },
    now: NOW
  })
  await store.commitProcessIdentity({
    sessionId,
    fence: 1,
    process: { hostId: 'local', pid: 4242, processStartTimeMs: NOW, spawnToken: 'spawn-a' },
    now: NOW
  })
  await store.proveOwner({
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
  const live = store.requireWritableRecord(sessionId)
  const mismatch = await applySendAccountMove(store, live, { accountId: 'b' })
  expect(mismatch.committed).toBe(false)
  const same = await applySendAccountMove(store, live, { accountId: 'a' })
  expect(same.committed).toBe(true)
  expect(store.requireWritableRecord(sessionId).selectedAccountId).toBe('a')
  const released = await store.evictProvenDeadOwner({
    sessionId,
    expectedFence: 1,
    probe: { outcome: 'pid-absent' },
    now: NOW
  })
  const malformed = await applySendAccountMove(store, released, { accountId: 'x'.repeat(300) })
  expect(malformed).toMatchObject({
    committed: false,
    result: {
      ok: false,
      refusal: { code: 'agent_session_operation_invalid', details: { reason: 'requestMalformed' } }
    }
  })
  const first = await applySendAccountMove(store, released, { accountId: 'b' })
  expect(first.committed).toBe(true)
  expect(store.requireWritableRecord(sessionId).pendingAccountMove).toEqual({
    accountId: 'b',
    launchFence: 1
  })
  const moved = store.requireWritableRecord(sessionId)
  const second = await applySendAccountMove(store, moved, { accountId: 'c' })
  expect(second.committed).toBe(true)
  if (first.committed) {
    await expect(first.revert()).rejects.toBeDefined()
    expect(store.requireWritableRecord(sessionId).pendingAccountMove?.accountId).toBe('c')
  }
  if (second.committed) {
    await second.revert()
  }
  expect(store.requireWritableRecord(sessionId).pendingAccountMove).toEqual({
    accountId: 'b',
    launchFence: 1
  })
  if (first.committed) {
    await first.revert()
  }
  expect(store.requireWritableRecord(sessionId).pendingAccountMove).toBeUndefined()
})
