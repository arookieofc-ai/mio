import { describe, expect, it } from 'vitest'
import {
  agentSessionLeaseFixture,
  agentSessionRecordFixture
} from '../../../../shared/agent-session/lifecycle/records/agent-session-record.test-fixture'
import {
  isAgentSessionHarnessSwitchRow,
  type AgentSessionHarnessSwitchRow
} from '../../../../shared/agent-session/lifecycle/provider-switch/agent-session-provider-switch'
import {
  decodePersistedAgentSessionRecord,
  encodeAgentSessionRecord
} from '../../../../shared/agent-session/lifecycle/records/agent-session-record-stored-form'
import { applyAgentSessionRecordCommand } from './agent-session-record-command'

const CODEX_HOME = { variable: 'CODEX_HOME', path: '/home/user/.codex' as const }

function releasedRecord() {
  return agentSessionRecordFixture(
    agentSessionLeaseFixture({
      ownerProcess: null,
      reservedSpawnToken: null,
      claimStatus: 'released',
      provenHandleLinkId: null
    })
  )
}

describe('agent session provider switch persistence', () => {
  it('commits a staged provider switch after the owner releases and writes it back unchanged', () => {
    const record = releasedRecord()
    const divider: AgentSessionHarnessSwitchRow = {
      fromAgent: 'claude',
      toAgent: 'codex',
      fromModel: 'claude-sonnet-4-5',
      toModel: 'gpt-5-codex',
      changedBy: {
        at: 3_000,
        via: 'settings',
        by: { kind: 'session', sessionId: record.sessionId }
      }
    }
    const next = applyAgentSessionRecordCommand(record, {
      kind: 'commit-provider-switch',
      commit: {
        provider: 'codex',
        accountHome: CODEX_HOME,
        options: { model: 'gpt-5-codex' },
        handoff: {
          fromProvider: 'claude',
          toProvider: 'codex',
          switchedAt: 3_000,
          contextRequired: true
        },
        divider,
        switchBoundaryOperationId: 'switch:3',
        now: 3_000
      }
    }).record

    expect(next.provider).toBe('codex')
    expect(next.accountHome).toEqual(CODEX_HOME)
    expect(next.providerHandleChain).toEqual([])
    expect(next.options).toEqual({ model: 'gpt-5-codex' })
    expect(next.providerSwitchedAtFence).toBe(8)
    expect(next.providerContextBoundary?.operationId).toBe('switch:3')
    expect(next.providerHandoff?.contextRequired).toBe(true)
    expect(next.providerSwitchDivider).toEqual(divider)

    const stored = encodeAgentSessionRecord(next)
    const decoded = decodePersistedAgentSessionRecord(stored)
    expect(decoded.normalized).toBe(false)
    expect(decoded.record.provider).toBe('codex')
    expect(decoded.record.providerHandoff).toEqual(next.providerHandoff)
    expect(decoded.record.providerSwitchDivider).toEqual(divider)
    expect(decoded.record.providerContextBoundary).toEqual(next.providerContextBoundary)
  })

  it('refuses a switch while a provider still owns the record', () => {
    expect(() =>
      applyAgentSessionRecordCommand(agentSessionRecordFixture(), {
        kind: 'commit-provider-switch',
        commit: {
          provider: 'codex',
          accountHome: CODEX_HOME,
          now: 3_000
        }
      })
    ).toThrow('agent_session_ownership_unknown')
  })

  it('accepts legacy switch dividers with only agent endpoints', () => {
    expect(isAgentSessionHarnessSwitchRow({ fromAgent: 'claude', toAgent: 'codex' })).toBe(true)
  })
})
