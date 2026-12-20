import { z } from 'zod'
import type { TuiAgent } from '../../shared/agent-launch/catalog/tui-agent'
import type { AgentSessionModelCatalogResult } from '../../shared/agent-session/agent-session-wire'
import { readAgentSessionUnavailable } from '../../shared/agent-session/failures/agent-session-availability'
import { installedAgentRefusal } from '../../shared/agent-launch/catalog/tui-agent-selection'
import { AGENT_SESSION_COHERENT_MODEL_CATALOG_CAPABILITY } from '../../shared/agent-session/capabilities/structured-agent-session-surface-capabilities'
import { AGENT_MODEL_CATALOG_REQUEST_TIMEOUT_MS } from '../../shared/agent-session/options/model-catalog/agent-model-catalog-request-timeout'
import { isNativeChatAgent } from '../../shared/agent-launch/permissions/agent-chat-permission-support'
import { finishedListingIds } from '../../shared/agent-session/options/model-catalog/structured-agent-session-listing-verified-ids'
import { getAgentSessionOptionLaunchCatalog } from '../../shared/agent-session/options/agent-session-option-catalog'
import {
  parseRoutableExecutionHostId,
  toSshExecutionHostId
} from '../../shared/execution-host/execution-host'
import { readOrchestrationCompatibilityEvidence } from '../../shared/orchestration/orchestration-compatibility-evidence'
import { isFloatingWorkspaceId } from '../../shared/workspace/identity/floating-workspace-worktree'
import type { RuntimeWorktreeRecord } from '../../shared/worktree/catalog/runtime-worktree-contracts'
import { getRequiredStringFlag } from '../arguments/flags'
import type { CommandHandler, HandlerContext } from '../dispatch/dispatch'
import { getWslCallerDistro } from '../hosts/wsl-caller-distro'
import { printResult } from '../output/command-result-output'
import { isLaunchedByAnotherRuntime } from '../runtime/connection/runtime-source-fence'
import { RuntimeClientError } from '../runtime/connection/types'
import { getCallerWorkspaceIds } from '../workspace-selection/caller-host-worktree-selection'
import {
  getRequiredWorktreeSelector,
  resolveCurrentWorktreeSelector
} from '../workspace-selection/workspace-selector'
import { parseCliAgent } from './agent-launch-request'
import { readInstalledAgents } from './installed-agents'

const CatalogHostStatus = z.object({
  runtimeId: z.string(),
  capabilities: z.array(z.string()).optional()
})

async function modelWorkspace({ flags, client, cwd }: HandlerContext) {
  let selector: string | undefined
  let callerHost: string | undefined
  if (flags.has('worktree')) {
    selector = await getRequiredWorktreeSelector(flags, 'worktree', cwd, client)
  } else if (!client.isRemote && !isLaunchedByAnotherRuntime(process.env, client.userDataPath)) {
    const host = readOrchestrationCompatibilityEvidence(process.env)?.host
    if (getWslCallerDistro(cwd) || host?.kind === 'wsl') {
      throw new RuntimeClientError(
        'capability_unsupported',
        'To list models in WSL, query a Mio runtime running inside that distro.'
      )
    }
    if (process.env.MIO_CLI_CWD && !host) {
      throw new RuntimeClientError(
        'worktree_execution_host_unresolved',
        'This forwarded shell did not identify its execution host. Pass --worktree with an exact workspace selector.'
      )
    }
    const id = getCallerWorkspaceIds().find((candidate) => !isFloatingWorkspaceId(candidate))
    if (host?.kind === 'ssh') {
      callerHost = toSshExecutionHostId(host.targetId)
      selector = id ? `id:${id}` : await resolveCurrentWorktreeSelector(cwd, client)
    } else if (id) {
      selector = `id:${id}`
    }
  }
  if (!selector) {
    return undefined
  }
  const response = await client.call<{ worktree: RuntimeWorktreeRecord }>('worktree.show', {
    worktree: selector,
    matchFolderWorkspaces: true
  })
  const { worktree } = response.result
  if (
    !parseRoutableExecutionHostId(worktree.hostId) ||
    (callerHost && worktree.hostId !== callerHost)
  ) {
    throw new RuntimeClientError(
      'worktree_execution_host_unresolved',
      'Mio could not verify the execution host for this workspace. Check its address with mio worktree show.'
    )
  }
  return response
}

async function readSingleAgentModels(ctx: HandlerContext, agent: TuiAgent) {
  const workspace = await modelWorkspace(ctx)
  if (workspace) {
    return readModelCatalogResponse(
      ctx.client,
      agent,
      workspace._meta.runtimeId,
      workspace.result.worktree
    )
  }
  const { result, _meta } = await readInstalledAgents(ctx.client)
  const refusal = installedAgentRefusal(agent, result.agents, result.settings?.disabledTuiAgents)
  if (refusal) {
    throw new RuntimeClientError(refusal.code, refusal.message, refusal.data)
  }
  return readModelCatalogResponse(ctx.client, agent, _meta.runtimeId)
}

function listedCatalog(agent: TuiAgent, catalog: AgentSessionModelCatalogResult) {
  if (
    catalog.origin !== 'unknown' &&
    !catalog.waitExpired &&
    finishedListingIds(catalog)?.every((id) => id.trim())
  ) {
    return { agent, ...catalog }
  }
  const reason = readAgentSessionUnavailable(catalog.unavailable)?.reason
  const reasons = {
    cliMissing: 'The agent CLI is missing.',
    agentCommandNotRunnable: 'The configured agent command cannot run.',
    notSignedIn: 'The provider account is signed out.'
  }
  const message = catalog.waitExpired
    ? 'Timed out waiting for the provider to finish listing models. Try again.'
    : reason
      ? reasons[reason]
      : catalog.listingInProgress
        ? 'The model listing is still in progress. Try again.'
        : 'The provider did not return a model listing for this host and workspace.'
  throw new RuntimeClientError(
    catalog.waitExpired ? 'model_catalog_timeout' : 'model_catalog_unavailable',
    `${agent}: ${message}`,
    { agent, ...catalog }
  )
}

function verifyCatalogRuntime(runtimeId: string, expected: string) {
  if (runtimeId !== expected) {
    throw new RuntimeClientError(
      'runtime_unavailable',
      'The connected Mio runtime changed after selecting the agent or workspace. Run the command again.'
    )
  }
}

async function readModelCatalogResponse(
  client: HandlerContext['client'],
  agent: TuiAgent,
  runtimeId: string,
  worktree?: RuntimeWorktreeRecord
) {
  const method = worktree ? 'preflight.agentModels' : 'agentSession.modelCatalog'
  const params = worktree
    ? { agent, worktreeId: worktree.id, worktreeHostId: worktree.hostId }
    : { agent, waitForListing: true }
  const deadline = Date.now() + AGENT_MODEL_CATALOG_REQUEST_TIMEOUT_MS
  const callOnce = (timeoutMs: number) =>
    client.call<AgentSessionModelCatalogResult>(method, params, {
      timeoutMs,
      requestSelection: {
        paramsForStatus: (raw) => {
          const status = CatalogHostStatus.safeParse(raw)
          if (
            !status.success ||
            !status.data.capabilities?.includes(AGENT_SESSION_COHERENT_MODEL_CATALOG_CAPABILITY)
          ) {
            throw new RuntimeClientError(
              'incompatible_runtime',
              'Update Mio on the connected host to discover provider model IDs.'
            )
          }
          verifyCatalogRuntime(status.data.runtimeId, runtimeId)
          return params
        }
      }
    })
  let response = await callOnce(AGENT_MODEL_CATALOG_REQUEST_TIMEOUT_MS)
  // Local IPC can answer with progress before the provider finishes listing.
  let previousKey = JSON.stringify(response.result)
  for (
    let attempts = 0;
    method === 'agentSession.modelCatalog' &&
    response.result.listingInProgress &&
    !response.result.waitExpired &&
    attempts < 16;
    attempts += 1
  ) {
    const remaining = deadline - Date.now()
    if (remaining <= 0) {
      break
    }
    const started = Date.now()
    response = await callOnce(remaining)
    const nextKey = JSON.stringify(response.result)
    if (nextKey === previousKey && Date.now() - started < 25) {
      break
    }
    previousKey = nextKey
  }
  return { ...response, result: listedCatalog(agent, response.result) }
}

function formatModelRow(row: { id: string; label: string; isDefault?: boolean }): string {
  return `${row.id}\t${row.label}${row.isDefault ? ' (default)' : ''}`
}

function supportsModelListing(agent: TuiAgent): boolean {
  return Boolean(
    getAgentSessionOptionLaunchCatalog(agent)?.supportsWorkerLaunchPreferences &&
    isNativeChatAgent(agent)
  )
}

function agentCatalogErrorMessage(agent: string, error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error)
  const prefix = `${agent}: `
  return raw.startsWith(prefix) ? raw.slice(prefix.length) : raw
}

type ListedAgentCatalog = ReturnType<typeof listedCatalog>
type AllAgentsModelEntry = ListedAgentCatalog | { agent: TuiAgent; models: []; error: string }

function formatAllAgentModels(entries: readonly AllAgentsModelEntry[]): string {
  if (entries.length === 0) {
    return 'No installed agents support listing models.'
  }
  return entries
    .map((entry) => {
      const body =
        'error' in entry
          ? `  (unavailable: ${entry.error})`
          : entry.models.map((row) => `  ${formatModelRow(row)}`).join('\n')
      return `${entry.agent}\n${body}`
    })
    .join('\n\n')
}

async function listAllAgentModels(ctx: HandlerContext): Promise<void> {
  const { client, json } = ctx
  const workspace = await modelWorkspace(ctx)
  const installed = await readInstalledAgents(client, workspace?.result.worktree)
  if (workspace) {
    verifyCatalogRuntime(installed._meta.runtimeId, workspace._meta.runtimeId)
  }
  const disabled = new Set(installed.result.settings?.disabledTuiAgents ?? [])
  const eligible = installed.result.agents.filter(
    (agent) => !disabled.has(agent) && supportsModelListing(agent)
  )
  const entries = await Promise.all(
    eligible.map(async (agent): Promise<AllAgentsModelEntry> => {
      try {
        const response = await readModelCatalogResponse(
          client,
          agent,
          installed._meta.runtimeId,
          workspace?.result.worktree
        )
        return response.result
      } catch (error) {
        if (
          error instanceof RuntimeClientError &&
          (error.code === 'method_not_found' ||
            error.code === 'incompatible_runtime' ||
            error.code === 'runtime_unavailable')
        ) {
          throw error
        }
        return { agent, models: [], error: agentCatalogErrorMessage(agent, error) }
      }
    })
  )
  printResult({ ...(workspace ?? installed), result: entries }, json, formatAllAgentModels)
}

export const AGENT_MODEL_HANDLERS: Record<string, CommandHandler> = {
  'agent models': async (ctx) => {
    const { flags, json } = ctx
    try {
      if (!flags.has('agent')) {
        await listAllAgentModels(ctx)
        return
      }
      const agent = parseCliAgent(getRequiredStringFlag(flags, 'agent'))
      if (!getAgentSessionOptionLaunchCatalog(agent)?.supportsWorkerLaunchPreferences) {
        throw new RuntimeClientError(
          'capability_unsupported',
          `Agent ${agent} does not support --model at launch.`
        )
      }
      if (!isNativeChatAgent(agent)) {
        throw new RuntimeClientError(
          'capability_unsupported',
          `The host model catalog does not support discovery for ${agent}.`
        )
      }
      const response = await readSingleAgentModels(ctx, agent)
      printResult(response, json, ({ models }) => models.map(formatModelRow).join('\n'))
    } catch (error) {
      if (error instanceof RuntimeClientError && error.code === 'method_not_found') {
        throw new RuntimeClientError(
          'incompatible_runtime',
          'Update Mio on the connected host and the workspace host to list agent models.'
        )
      }
      throw error
    }
  }
}
