import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { botTarget, type BotOnHost } from '@/lib/bot-hosts'
import type { BotReadAuthority } from '@/components/bots/bot-read-authority'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { prepareAutomationLaunchSetup } from './automation-capability-probe'
import type {
  Automation,
  AutomationUpdateInput
} from '../../../../shared/automations/automation-definition'
import { canonicalAutomationSchedule } from '../../../../shared/automations/scheduling/automation-schedule-canonical-form'
import type { AutomationRun } from '../../../../shared/automations/history/automation-run'
import { parseExecutionHostId } from '../../../../shared/execution-host/execution-host'

type RuntimeAutomationUpdateInput = Omit<AutomationUpdateInput, 'projectId' | 'workspaceId'> & {
  repo?: string
  workspace?: string
}

export type AutomationHostTarget =
  | { kind: 'local' }
  | { kind: 'environment'; environmentId: string }

export function getAutomationTargetFromHostId(
  hostId: string | null | undefined
): AutomationHostTarget {
  const parsed = parseExecutionHostId(hostId)
  return parsed?.kind === 'runtime'
    ? { kind: 'environment', environmentId: parsed.environmentId }
    : { kind: 'local' }
}

export function getAutomationOwnerTarget(
  automation: Pick<Automation, 'runContext'>,
  sourceTarget?: AutomationHostTarget | null
): AutomationHostTarget {
  if (sourceTarget?.kind === 'environment') {
    return sourceTarget
  }
  return getAutomationTargetFromHostId(automation.runContext?.hostId)
}

/** Renames the desktop input's target fields to the wire contract every authority speaks. */
function toRuntimeAutomationUpdateInput(
  input: AutomationUpdateInput
): RuntimeAutomationUpdateInput {
  const { projectId, workspaceId, ...rest } = input
  return {
    ...rest,
    ...(rest.rrule !== undefined ? { rrule: canonicalAutomationSchedule(rest.rrule) } : {}),
    ...(projectId !== undefined ? { repo: `id:${projectId}` } : {}),
    ...(workspaceId !== undefined
      ? { workspace: workspaceId ? `id:${workspaceId}` : undefined }
      : {})
  }
}

export async function listAutomationsForTarget(
  target: AutomationHostTarget
): Promise<Automation[]> {
  const result = await callRuntimeRpc<{ automations: Automation[] }>(
    target,
    'automation.list',
    undefined,
    { timeoutMs: 15_000 }
  )
  return result.automations
}

export async function listAutomationRunsForTarget(
  target: AutomationHostTarget,
  automationId: string,
  expectedEnvironmentPairingRevision?: number
): Promise<AutomationRun[]> {
  const result = await callRuntimeRpc<{ runs: AutomationRun[] }>(
    target,
    'automation.runs',
    { automationId },
    { timeoutMs: 15_000, expectedEnvironmentPairingRevision }
  )
  return result.runs
}

export async function showAutomationForTarget(
  target: AutomationHostTarget,
  automationId: string
): Promise<Automation> {
  const result = await callRuntimeRpc<{ automation: Automation }>(
    target,
    'automation.show',
    { id: automationId },
    { timeoutMs: 15_000 }
  )
  return result.automation
}

/** Its host's message for an id it does not have. */
export function isAutomationNotFoundError(error: unknown): boolean {
  return error instanceof Error && error.message.startsWith('Automation not found')
}

/** The newest few runs; a host without paging sends them all, newest first. */
export async function listRecentAutomationRunsForTarget(
  target: AutomationHostTarget,
  automationId: string,
  limit: number
): Promise<AutomationRun[]> {
  const result = await callRuntimeRpc<{ runs: AutomationRun[] }>(
    target,
    'automation.runs',
    { automationId, limit },
    { timeoutMs: 15_000 }
  )
  return result.runs.slice(0, limit)
}

export async function updateAutomationForTarget(
  automation: Pick<Automation, 'id' | 'runContext'>,
  updates: AutomationUpdateInput,
  sourceTarget?: AutomationHostTarget | null
): Promise<Automation> {
  const target = getAutomationOwnerTarget(automation, sourceTarget)
  const prepared = await prepareAutomationLaunchSetup(
    target.kind === 'environment'
      ? {
          kind: 'runtime',
          environmentId: target.environmentId,
          pairingRevision: 0
        }
      : { kind: 'desktop' },
    updates
  )
  const result = await callRuntimeRpc<{ automation: Automation }>(
    target,
    'automation.update',
    { id: automation.id, updates: toRuntimeAutomationUpdateInput(prepared) },
    { timeoutMs: 15_000 }
  )
  return result.automation
}

export async function deleteAutomationForTarget(
  automation: Pick<Automation, 'id' | 'runContext'>,
  sourceTarget?: AutomationHostTarget | null
): Promise<void> {
  const target = getAutomationOwnerTarget(automation, sourceTarget)
  await callRuntimeRpc(target, 'automation.delete', { id: automation.id }, { timeoutMs: 15_000 })
}

/** Where a bot automation's delete may go: only the incarnation that listed it, never a recapture. */
export function botAutomationDeleteRoute(
  authority: BotReadAuthority,
  target: RuntimeClientTarget
): { target: AutomationHostTarget; expectedEnvironmentPairingRevision?: number } | null {
  if (authority.kind === 'local') {
    return target.kind === 'local' ? { target: { kind: 'local' } } : null
  }
  return authority.kind === 'environment' &&
    target.kind === 'environment' &&
    target.environmentId === authority.environmentId
    ? {
        target: { kind: 'environment', environmentId: authority.environmentId },
        expectedEnvironmentPairingRevision: authority.pairingRevision
      }
    : null
}

/** Deletes a bot's automation on the host incarnation whose read listed it. */
export async function deleteBotAutomation(
  bot: BotOnHost,
  automationId: string,
  authority: BotReadAuthority
): Promise<void> {
  const route = botAutomationDeleteRoute(authority, botTarget(bot))
  if (!route) {
    throw new Error('The host that listed the automation is unavailable.')
  }
  await callRuntimeRpc(
    route.target,
    'automation.delete',
    { id: automationId },
    {
      timeoutMs: 15_000,
      ...(route.expectedEnvironmentPairingRevision === undefined
        ? {}
        : { expectedEnvironmentPairingRevision: route.expectedEnvironmentPairingRevision })
    }
  )
}

export async function runAutomationNowForTarget(
  automation: Pick<Automation, 'id' | 'runContext'>,
  sourceTarget?: AutomationHostTarget | null
): Promise<AutomationRun> {
  const target = getAutomationOwnerTarget(automation, sourceTarget)
  const result = await callRuntimeRpc<{ run: AutomationRun }>(
    target,
    'automation.runNow',
    { id: automation.id },
    { timeoutMs: 15_000 }
  )
  return result.run
}
