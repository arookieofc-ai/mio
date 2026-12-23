import { readAgentHookAdmissionPhase } from '../../../shared/agent-hook-listener/configuration/agent-hook-consent'
import type {
  AgentHookInstallStatus,
  AgentHookTarget
} from '../../../shared/agent-hook-listener/configuration/agent-hook-types'
import { isManagedAgentHookTarget } from '../../../shared/agent-hook-listener/configuration/managed-agent-hook-targets'
import { normalizeDisabledTuiAgents } from '../../../shared/agent-launch/catalog/tui-agent-selection'
import {
  isAgentStatusHooksEnabled,
  isAgentStatusHooksEnabledForAgent
} from '../../../shared/agent-hook-listener/configuration/agent-status-hooks-setting'
import { MANAGED_AGENT_HOOK_STATUS_READERS } from './managed-agent-hook-registry'
import { errorStatus, managedAgentHookEvents } from './managed-agent-hook-status-report'

import { removeHooks, type RemoveOptions } from './managed-agent-hook-removal'
export { removeManagedAgentHooksAsync } from './managed-agent-hook-removal'
import {
  installHooks,
  refreshScripts,
  type InstallOptions,
  type ManagedHookSettings,
  type RefreshOptions
} from './managed-agent-hook-install'

type ApplyOptions = InstallOptions & {
  cleanupOnly?: boolean
  /** Off means skip, never remove: another Mio's panes run on these same user-global entries. */
  keepSharedEntries?: boolean | (() => Promise<boolean>)
}

export type StartupManagedHookAction = 'install' | 'skip'

// Settings are per profile but hooks are user-global; startup removal would break other instances.
export function resolveStartupManagedHookAction(
  settings: ManagedHookSettings
): StartupManagedHookAction {
  return isAgentStatusHooksEnabled(settings) ? 'install' : 'skip'
}

export function shouldContinueManagedHookStartup(
  isQuitting: boolean,
  settings: ManagedHookSettings,
  agent: AgentHookTarget
): boolean {
  return !isQuitting && isAgentStatusHooksEnabledForAgent(settings, agent)
}

let managedWork = Promise.resolve()

// Queue only the outer command. Cleanup must drain earlier writes even if one failed.
export function serializeManagedAgentHookWork<T>(
  settings: ManagedHookSettings,
  run: () => Promise<T>
): Promise<T> {
  if (readAgentHookAdmissionPhase(settings) === null) {
    return run()
  }
  const result = managedWork.then(run)
  managedWork = Promise.allSettled([result]).then(() => undefined)
  void managedWork.then(() => managedAgentHookEvents.emit('changed'))
  return result
}

// Refresh owned scripts before CLI presence gating; user-wide configs may still invoke them.
export function refreshManagedAgentHookScripts(
  options: RefreshOptions = {},
  settings: ManagedHookSettings = null
): Promise<void> {
  return serializeManagedAgentHookWork(settings, () => refreshScripts(options, settings))
}

export function installManagedAgentHooks(
  settings: ManagedHookSettings = null,
  options: InstallOptions = {}
): Promise<AgentHookInstallStatus[]> {
  return serializeManagedAgentHookWork(settings, () => installHooks(settings, options))
}

export function removeManagedAgentHooks(
  options: RemoveOptions & { keepSharedEntries?: () => Promise<boolean> } = {}
): Promise<AgentHookInstallStatus[]> {
  return serializeManagedAgentHookWork(options.launchSettings ?? null, async () =>
    options.keepSharedEntries && (await options.keepSharedEntries()) ? [] : removeHooks(options)
  )
}

export async function getManagedAgentHookStatuses(
  agents?: readonly string[]
): Promise<AgentHookInstallStatus[]> {
  const readers = agents
    ? MANAGED_AGENT_HOOK_STATUS_READERS.filter(([agent]) => agents.includes(agent))
    : MANAGED_AGENT_HOOK_STATUS_READERS
  return await Promise.all(
    readers.map(async ([agent, getStatus]) => {
      try {
        return await getStatus()
      } catch (error) {
        return errorStatus(agent, error)
      }
    })
  )
}

export function applyAgentStatusHooksEnabled(
  enabled: boolean,
  settings: ManagedHookSettings = null,
  options: ApplyOptions = {}
): Promise<AgentHookInstallStatus[]> {
  return serializeManagedAgentHookWork(settings, () => applyHooks(enabled, settings, options))
}

async function applyHooks(
  enabled: boolean,
  settings: ManagedHookSettings,
  options: ApplyOptions
): Promise<AgentHookInstallStatus[]> {
  const admission = settings?.agentHookAdmission
  const waiting = admission?.version === 3 && admission.phase === 'waiting'
  const automaticOff = admission?.version === 3 && admission.autoOff
  const guard = options.keepSharedEntries
  const keepSharedEntries = () => (typeof guard === 'function' ? guard() : guard)
  const launchSettings = settings ?? undefined
  if (!enabled && !waiting && !automaticOff) {
    return (await keepSharedEntries())
      ? await getManagedAgentHookStatuses()
      : await removeHooks({ agents: options.agents, launchSettings })
  }
  const disabled = normalizeDisabledTuiAgents(settings?.disabledTuiAgents)
    .filter(isManagedAgentHookTarget)
    .filter((agent) => !options.agents || options.agents.includes(agent))
  const installed = options.cleanupOnly || waiting ? [] : await installHooks(settings, options)
  const disabledToRemove = options.shouldContinue
    ? disabled.filter((agent) => !options.shouldContinue?.(agent))
    : disabled
  if (disabledToRemove.length === 0 || (await keepSharedEntries())) {
    return installed
  }
  const statuses = await removeHooks({ agents: disabledToRemove, launchSettings })
  const removed = new Map(statuses.map((status) => [status.agent, status]))
  return installed.map((status) => removed.get(status.agent) ?? status)
}
