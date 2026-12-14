import { automationFolderWorkflowId } from '../../../shared/automations/ownership/folder-workflow'
import { onceDueAt } from '../../../shared/automation-once'
import { resolveAutomationWorkspaceHost } from '../../../shared/automations/ownership/automation-workspace-pin'
import {
  getRepoSshConnectionId,
  toSshExecutionHostId
} from '../../../shared/execution-host/execution-host'
import { automationCreateIdentity } from './automation-create-identity'
import type { Repo } from '../../../shared/repository/repo-types'
import { findAutomationRepoForWrite } from '../../../shared/automations/ownership/automation-repo-target'
import {
  applyAutomationLaunchSetupPatch,
  automationWithLaunchSetup
} from '../../../shared/automations/launch/automation-launch-setup'
import { randomUUID } from 'node:crypto'
import type {
  Automation,
  AutomationCreateInput
} from '../../../shared/automations/automation-definition'
import type { AutomationRun } from '../../../shared/automations/history/automation-run'
import type { PersistedState } from '../../../shared/mio-profiles/persisted-state-types'
import { normalizeAutomationPrecheck } from '../../../shared/automations/launch/automation-precheck'
import {
  assertAutomationExtraAgentArgs,
  storedExtraAgentArgs
} from '../../../shared/automations/launch/automation-extra-agent-args-record'
import { settleAutomationTriggers } from '../../webhooks/webhook-rule-check'
import { deriveAutomationExecutionTargetForCreate } from '../../../shared/automations/ownership/automation-execution-target'
import {
  assertAutomationDestination,
  assertExecutionTargetMatchesDestination,
  type AutomationDestination
} from '../../../shared/automations/ownership/automation-owner-precondition'
import {
  getAutomationContextsForRepo,
  getAutomationSchedulerOwner,
  applyAutomationSetupTrust,
  normalizeAutomationSessionReuse,
  normalizeAutomationSetupDecisionForWorkspaceMode
} from './automation-context-migration'
import { firstAutomationRunAt } from './automation-schedule-operations'
import { canonicalAutomationSchedule } from '../../../shared/automations/scheduling/automation-schedule-canonical-form'
import { botAndTriggerFields } from './automation-bot-trigger-fields'
import { refuseManagedMiodHost } from '../../automations/ownership/miod-fenced-automation'
import {
  automationProjectionContext,
  folderWorkspaceHostState,
  automationWorkspaceSshPin,
  sshTargetGenerationForConnection,
  type AutomationStorageAuthority
} from './automation-owner-projection'

export type AutomationDefinitionOperations = {
  state: PersistedState
  storageAuthority: AutomationStorageAuthority
  flush: () => void
  recordCreated: () => void
  recordAutomationRunsMutation?: (runs: readonly AutomationRun[]) => void
}

function byName(left: Automation, right: Automation): number {
  return left.name.localeCompare(right.name)
}

function listedAutomation(automation: Automation): Automation {
  return automationWithLaunchSetup(normalizeAutomationSessionReuse(automation))
}

export function listAutomations(state: PersistedState): Automation[] {
  return (state.automations ?? []).map(listedAutomation).sort(byName)
}

const definitionsById = new WeakMap<readonly Automation[], Map<string, Automation>>()

export function findListedAutomation(state: PersistedState, id: string): Automation | undefined {
  const rows = state.automations ?? []
  let byId = definitionsById.get(rows)
  if (!byId) {
    byId = new Map()
    for (const row of rows) {
      const first = byId.get(row.id)
      if (!first || byName(row, first) < 0) {
        byId.set(row.id, row)
      }
    }
    definitionsById.set(rows, byId)
  }
  const found = byId.get(id)
  return found && listedAutomation(found)
}

export function listAutomationTickEntries(state: PersistedState, now: number) {
  return (state.automations ?? []).toSorted(byName).map((automation) => ({
    id: automation.id,
    wait: Boolean(automation.once),
    due:
      !automation.enabled || (onceDueAt(automation) ?? automation.nextRunAt) > now
        ? undefined
        : listedAutomation(automation)
  }))
}

export function createAutomation(
  operations: AutomationDefinitionOperations,
  input: AutomationCreateInput,
  // id: chosen by a caller that registered it elsewhere first (a webhook's mint).
  options?: { destination?: AutomationDestination; id?: string; resolvedRepo?: Repo }
): Automation {
  if (input.creationKey) {
    const existing = (operations.state.automations ?? []).find(
      (automation) => automation.creationKey === input.creationKey
    )
    if (existing) {
      return automationWithLaunchSetup(existing)
    }
  }
  const repo = findAutomationRepoForWrite(
    operations.state.repos,
    input.projectId,
    input.runContext,
    options?.resolvedRepo
  )
  const now = Date.now()
  const workspaceId = input.workspaceMode === 'existing' ? (input.workspaceId ?? null) : null
  const workspaceSshPin = automationWorkspaceSshPin(operations.state, workspaceId)
  const folderHost = automationFolderWorkflowId({ ...input, workspaceId })
    ? resolveAutomationWorkspaceHost(folderWorkspaceHostState(operations.state), workspaceId)
    : undefined
  if (
    folderHost &&
    folderHost.kind !== 'local' &&
    (folderHost.kind !== 'ssh' || workspaceSshPin?.generation === undefined)
  ) {
    throw new Error('The folder workflow workspace has no runnable host.')
  }
  const executionOwner: Pick<Repo, 'connectionId' | 'executionHostId'> | undefined = folderHost
    ? {
        executionHostId:
          folderHost.kind === 'ssh' ? toSshExecutionHostId(folderHost.targetId) : 'local'
      }
    : repo
  // v1 bots live on this computer and have no project to derive a host from.
  const executionTarget = input.bot
    ? ({ executionTargetType: 'local', executionTargetId: 'local' } as const)
    : deriveAutomationExecutionTargetForCreate({
        repo: executionOwner,
        sshTargetGeneration: sshTargetGenerationForConnection(
          operations.state,
          executionOwner ? getRepoSshConnectionId(executionOwner) : undefined
        ),
        workspaceSshPin
      })
  refuseManagedMiodHost(operations.state, executionTarget, workspaceSshPin)
  if (options?.destination) {
    const context = automationProjectionContext(
      operations.state,
      operations.storageAuthority,
      false
    )
    assertAutomationDestination(options.destination, context)
    assertExecutionTargetMatchesDestination(executionTarget, options.destination, workspaceSshPin)
  }
  const schedulerOwner = getAutomationSchedulerOwner(executionOwner)
  const contexts = getAutomationContextsForRepo(repo, operations.state.projectHostSetups ?? [])
  const setup = applyAutomationLaunchSetupPatch(input)
  const extraAgentArgs = storedExtraAgentArgs(setup.extraAgentArgs)
  const automation: Automation = {
    id: options?.id ?? randomUUID(),
    ...automationCreateIdentity(input),
    name: input.name.trim() || 'Untitled automation',
    prompt: input.prompt,
    precheck: normalizeAutomationPrecheck(input.precheck),
    agentId: input.agentId,
    ...(setup.surface ? { surface: setup.surface } : {}),
    ...(setup.launchPreferences !== undefined
      ? { launchPreferences: setup.launchPreferences }
      : {}),
    ...(setup.agentArgs !== undefined ? { agentArgs: setup.agentArgs } : {}),
    ...(extraAgentArgs !== undefined ? { extraAgentArgs } : {}),
    // Prefer authority-local contexts; client-assigned runtime IDs cannot identify this store's host.
    runContext: contexts.runContext ?? input.runContext ?? null,
    sourceContext: contexts.sourceContext ?? input.sourceContext ?? null,
    ...botAndTriggerFields(input),
    projectId: input.projectId,
    ...executionTarget,
    schedulerOwner,
    workspaceMode: input.workspaceMode,
    workspaceId,
    baseBranch: input.workspaceMode === 'new_per_run' ? (input.baseBranch ?? null) : null,
    setupDecision: normalizeAutomationSetupDecisionForWorkspaceMode(
      input.workspaceMode,
      input.setupDecision
    ),
    reuseSession: input.workspaceMode === 'existing' ? (input.reuseSession ?? false) : false,
    timezone: input.timezone,
    rrule: canonicalAutomationSchedule(input.rrule),
    dtstart: input.dtstart,
    enabled: input.enabled ?? true,
    nextRunAt: firstAutomationRunAt(input, operations.storageAuthority, now),
    missedRunPolicy: 'run_once_within_grace',
    missedRunGraceMinutes: input.missedRunGraceMinutes ?? 720,
    createdAt: now,
    updatedAt: now
  }
  applyAutomationSetupTrust(automation, input)
  assertAutomationExtraAgentArgs(automation)
  settleAutomationTriggers(automation)
  operations.state.automations = [...(operations.state.automations ?? []), automation]
  operations.recordCreated()
  operations.flush()
  return automationWithLaunchSetup(automation)
}

export { updateAutomation } from './automation-definition-update'
export { deleteAutomation } from './automation-definition-removal'
