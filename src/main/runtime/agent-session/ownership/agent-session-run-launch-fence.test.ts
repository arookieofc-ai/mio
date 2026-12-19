import { expect, it } from 'vitest'
import type { AgentSessionRecord } from '../../../../shared/agent-session/lifecycle/agent-session-record'
import {
  agentSessionRunLaunchFence,
  agentSessionRunPlacement
} from '../../../../shared/agent-session/lifecycle/agent-session-run-placement'
import { commitAgentSessionProcessIdentity } from './agent-session-lease-transitions'

const daemon = { instance: 'nonce-1', pid: 4321, startedAtMs: 1_000 }

function reservedRecord(
  fence: number,
  spawnToken: string,
  previous?: AgentSessionRecord
): AgentSessionRecord {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the commit reads only these lease fields.
  return {
    ...previous,
    lease: {
      sessionId: 'session-1',
      runtimeKind: 'managed',
      runtimeFence: fence,
      handoffStage: 'new-owner-proving',
      provenHandleLinkId: null,
      ownerProcess: null,
      reservedSpawnToken: spawnToken,
      leaseDeadlineAt: 100_000,
      lastRenewedAt: 0,
      handoffOperationId: null,
      claimKeyId: 'key-1',
      claimStatus: 'reserved',
      unreconciled: false,
      deathEvidence: null
    }
  } as unknown as AgentSessionRecord
}

function commit(
  record: AgentSessionRecord,
  spawnToken: string,
  relayId: string,
  runDaemon = daemon
): AgentSessionRecord {
  return commitAgentSessionProcessIdentity({
    record,
    sessionId: 'session-1',
    fence: record.lease.runtimeFence,
    process: { hostId: 'local', pid: 777, processStartTimeMs: 2_000, spawnToken },
    placement: { kind: 'relayed', relayId, daemon: runDaemon },
    now: 3_000
  })
}

it('keeps a reattached relayed run on its launch fence and a replacement on its own', () => {
  const launched = commit(reservedRecord(5, 't1'), 't1', 'relay-1')
  expect(agentSessionRunPlacement(launched)).toMatchObject({ fence: 5, kind: 'relayed' })
  expect(agentSessionRunLaunchFence(launched, 5)).toBe(5)

  // Reattach: same relay and daemon start at a later fence, so the run keeps its first fence.
  const persistedRoundTrip: AgentSessionRecord = JSON.parse(JSON.stringify(launched))
  const reattached = commit(reservedRecord(9, 't2', persistedRoundTrip), 't2', 'relay-1')
  expect(agentSessionRunPlacement(reattached)).toMatchObject({ fence: 9, launchFence: 5 })
  expect(agentSessionRunLaunchFence(reattached, 9)).toBe(5)
  expect(agentSessionRunLaunchFence(reattached, 5)).toBe(5)

  // A replacement spawns a fresh relay: no continuity, exact matching as before.
  const replaced = commit(reservedRecord(12, 't3', reattached), 't3', 'relay-2')
  expect(agentSessionRunPlacement(replaced)).toMatchObject({ fence: 12 })
  expect(agentSessionRunPlacement(replaced)).not.toHaveProperty('launchFence')
  expect(agentSessionRunLaunchFence(replaced, 12)).toBe(12)

  // Another daemon start can never vouch for the old relay's run, even if an id collided.
  const restarted = commit(reservedRecord(15, 't4', reattached), 't4', 'relay-1', {
    ...daemon,
    instance: 'nonce-2'
  })
  expect(agentSessionRunPlacement(restarted)).not.toHaveProperty('launchFence')
  expect(agentSessionRunLaunchFence(restarted, 15)).toBe(15)
})
