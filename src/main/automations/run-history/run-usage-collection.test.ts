import { expect, it, vi } from 'vitest'
import type { AutomationUsageClient } from '../../../shared/backend/backend-service-contract'
import type { Automation } from '../../../shared/automations/automation-definition'
import {
  unavailableAutomationRunUsage,
  type AutomationRun
} from '../../../shared/automations/history/automation-run'
import { agentSessionConversationView } from '../../../shared/agent-session/lifecycle/leases/agent-session-conversation-view'
import { codexProviderHandle } from '../../../shared/agent-session/lifecycle/provider-handles/agent-session-provider-handle-encoding'
import { agentSessionRecordFixture } from '../../../shared/agent-session/lifecycle/records/agent-session-record.test-fixture'
import { readAgentSessionRecordStore } from '../../runtime/orchestration/addressing/session-lineage/structured-session-lineage'
import { collectAutomationRunUsage } from './run-usage-collection'

vi.mock(
  '../../runtime/orchestration/addressing/session-lineage/structured-session-lineage',
  () => ({
    readAgentSessionRecordStore: vi.fn()
  })
)

const AUTOMATION: Automation = {
  id: 'a-1',
  name: 'Scout',
  prompt: 'Look around',
  precheck: null,
  agentId: 'claude',
  runContext: null,
  projectId: 'repo-1',
  executionTargetType: 'local',
  executionTargetId: 'local',
  schedulerOwner: 'local_host_service',
  workspaceMode: 'existing',
  workspaceId: 'workspace-1',
  baseBranch: null,
  reuseSession: false,
  timezone: 'UTC',
  rrule: 'FREQ=DAILY;BYHOUR=9;BYMINUTE=0',
  dtstart: 1,
  enabled: true,
  nextRunAt: 2,
  missedRunPolicy: 'run_once_within_grace',
  missedRunGraceMinutes: 720,
  createdAt: 1,
  updatedAt: 1
}

const CHAT_RUN: AutomationRun = {
  id: 'run-1',
  automationId: 'a-1',
  title: 'Scout #1',
  scheduledFor: 10,
  status: 'completed',
  trigger: 'scheduled',
  workspaceId: 'workspace-1',
  sessionKind: 'chat',
  chatSessionId: 'session-alpha-1',
  terminalSessionId: null,
  terminalPaneKey: null,
  terminalPtyId: null,
  outputSnapshot: null,
  precheckResult: null,
  usage: null,
  error: null,
  startedAt: 100,
  dispatchedAt: 100,
  createdAt: 10
}

const THREAD_ID = 'thread-1'

function mockRecord(provider: string): void {
  const record = agentSessionRecordFixture()
  const view = agentSessionConversationView({
    ...record,
    provider,
    providerHandleChain: [
      { ...record.providerHandleChain[0], handle: codexProviderHandle(THREAD_ID) }
    ]
  })
  vi.mocked(readAgentSessionRecordStore).mockReturnValue({
    getRecord: (sessionId) => (sessionId === view.sessionId ? view : null),
    listRecords: () => [view]
  })
}

it('attributes a completed run to the original provider session after the automation switches agents', async () => {
  mockRecord('codex')
  const codexUsage: AutomationUsageClient = {
    getAutomationRunUsage: async (input) => ({
      ...unavailableAutomationRunUsage(input.completedAt ?? 0, 'codex', 'scan_failed', ''),
      status: 'known',
      providerSessionId: input.providerSessionId ?? null,
      unavailableReason: null,
      unavailableMessage: null
    })
  }

  const usage = await collectAutomationRunUsage({
    automation: AUTOMATION,
    run: CHAT_RUN,
    claudeUsage: null,
    codexUsage
  })

  expect(usage).toMatchObject({ status: 'known', provider: 'codex', providerSessionId: THREAD_ID })
})

it('keeps an unsupported run unattributed after an automation switch', async () => {
  mockRecord('antigravity')
  const usage = await collectAutomationRunUsage({
    automation: { ...AUTOMATION, agentId: 'codex' },
    run: CHAT_RUN,
    claudeUsage: null,
    codexUsage: null
  })

  expect(usage).toMatchObject({ provider: null, unavailableReason: 'provider_unsupported' })
})
