import type {
  MagpieAccountsResponse,
  MagpieAgentsResponse,
  MagpieGatewayControlPlaneInfo,
  MagpieGroupsResponse,
  MagpieLogsResponse,
  MagpieModelsResponse,
  MagpieProvidersResponse,
  MagpieProfilesResponse,
  MagpieQuotasResponse,
  MagpieSessionsResponse,
  MagpieStatusSnapshot,
  MagpieSyncResponse,
  MagpieUsagePeriod,
  MagpieUsageSummary,
  MagpieWebControlPlaneInfo
} from '../../shared/magpie/magpie-types'
import { magpieAgentMatchesProvider } from '../../shared/magpie/magpie-agent-provider'
import { runKeyedSerializedOperation } from '../../shared/concurrency/keyed-serialized-operations'
import { AGY_HOST_SELECTION } from '../antigravity/agy-account-selection'
import { listMagpieAccounts, refreshMagpieAccounts, switchMagpieAccount } from './magpie-accounts'
import {
  assertMagpieAgentName,
  disconnectMagpieAgent,
  listMagpieAgents,
  setMagpieAgentModel
} from './magpie-agents'
import { setMagpieAccountAuthority } from './magpie-account-precedence'
import { findMagpieBinary, resolveMagpieGatewayTarget } from './magpie-discovery'
import { readMagpieLogs } from './magpie-logs'
import { listMagpieProviders } from './magpie-providers'
import { listMagpieSessions } from './magpie-sessions'
import { listMagpieGroupsWithHidden, syncMagpieCatalog } from './magpie-groups'
import {
  fetchMagpieModels,
  fetchMagpieQuotas,
  fetchMagpieUsage,
  probeMagpieGateway
} from './magpie-gateway-client'
import {
  ensureManagedMagpieGateway,
  getManagedMagpieGatewayState,
  stopManagedMagpieGateway
} from './magpie-gateway-supervisor'
import {
  ensureManagedMagpieWeb,
  getManagedMagpieWebState,
  stopManagedMagpieWeb
} from './magpie-web-supervisor'
import {
  deleteMagpieProfile,
  listMagpieProfiles,
  saveMagpieProfile,
  applyMagpieProfileSnapshot
} from './magpie-profiles'

export async function getMagpieStatus(signal?: AbortSignal): Promise<MagpieStatusSnapshot> {
  const [binaryPath, target] = await Promise.all([findMagpieBinary(), resolveMagpieGatewayTarget()])
  setMagpieAccountAuthority(binaryPath !== null)
  const probe = await probeMagpieGateway(target.baseUrl, signal)
  const managedGateway = getManagedMagpieGatewayState()
  return {
    binary: {
      found: binaryPath !== null,
      path: binaryPath
    },
    gateway: {
      configuredPort: target.port,
      baseUrl: target.baseUrl,
      reachable: probe.reachable,
      version: probe.version,
      error: probe.error,
      managedByMio: probe.reachable && managedGateway.running,
      role: target.file?.serves ?? null,
      pid: target.file?.pid ?? null
    },
    web: getManagedMagpieWebState()
  }
}

export async function getMagpieModels(signal?: AbortSignal): Promise<MagpieModelsResponse> {
  const target = await resolveMagpieGatewayTarget()
  const models = await fetchMagpieModels(target.baseUrl, signal)
  return {
    baseUrl: target.baseUrl,
    models
  }
}

export async function getMagpieQuotas(signal?: AbortSignal): Promise<MagpieQuotasResponse> {
  const target = await resolveMagpieGatewayTarget()
  const quotas = await fetchMagpieQuotas(target.baseUrl, signal)
  return { quotas }
}

export async function getMagpieUsage(
  period: MagpieUsagePeriod = 'today',
  signal?: AbortSignal
): Promise<MagpieUsageSummary> {
  const target = await resolveMagpieGatewayTarget()
  return fetchMagpieUsage(target.baseUrl, period, signal)
}

export async function startMagpieWeb(): Promise<MagpieWebControlPlaneInfo> {
  return ensureManagedMagpieWeb()
}

export async function stopMagpieWeb(): Promise<MagpieWebControlPlaneInfo> {
  return stopManagedMagpieWeb()
}

export async function startMagpieGateway(): Promise<MagpieGatewayControlPlaneInfo> {
  return ensureManagedMagpieGateway()
}

export async function stopMagpieGateway(): Promise<MagpieGatewayControlPlaneInfo> {
  return stopManagedMagpieGateway()
}

export async function getMagpieAgents(): Promise<MagpieAgentsResponse> {
  const agents = await listMagpieAgents()
  return { agents }
}

export async function applyMagpieAgentModel(args: {
  agent: string
  model: string
  effort?: string
}): Promise<MagpieAgentsResponse> {
  await setMagpieAgentModel(args)
  return getMagpieAgents()
}

export async function removeMagpieAgentConnection(agent: string): Promise<MagpieAgentsResponse> {
  await disconnectMagpieAgent(agent)
  return getMagpieAgents()
}

export async function getMagpieProfiles(): Promise<MagpieProfilesResponse> {
  const profiles = await listMagpieProfiles()
  return { profiles }
}

export async function createMagpieProfile(name: string): Promise<MagpieProfilesResponse> {
  const profiles = await saveMagpieProfile(name)
  return { profiles }
}

export async function applyMagpieProfile(name: string): Promise<{
  profiles: MagpieProfilesResponse['profiles']
  agents: MagpieAgentsResponse['agents']
}> {
  await applyMagpieProfileSnapshot(name)
  const [profiles, agentsResponse] = await Promise.all([listMagpieProfiles(), getMagpieAgents()])
  return { profiles, agents: agentsResponse.agents }
}

export async function removeMagpieProfile(name: string): Promise<MagpieProfilesResponse> {
  const profiles = await deleteMagpieProfile(name)
  return { profiles }
}

export async function getMagpieGroups(): Promise<MagpieGroupsResponse> {
  return listMagpieGroupsWithHidden()
}

export async function refreshMagpieCatalog(): Promise<MagpieSyncResponse> {
  const output = await syncMagpieCatalog()
  return { output }
}

export async function getMagpieAccounts(agent?: string): Promise<MagpieAccountsResponse> {
  const safeAgent = agent !== undefined ? assertMagpieAgentName(agent) : undefined
  const accounts = await listMagpieAccounts(safeAgent)
  AGY_HOST_SELECTION.seedMagpieAccount(accounts)
  return { accounts }
}

const accountSwitches = new Map<string, Promise<void>>()

export async function applyMagpieAccountSwitch(args: {
  agent: string
  target: string
}): Promise<MagpieAccountsResponse> {
  const agent = assertMagpieAgentName(args.agent)
  const switchAccount = () => switchMagpieAccount(agent, args.target)
  await (magpieAgentMatchesProvider(agent, 'antigravity')
    ? runKeyedSerializedOperation(accountSwitches, 'antigravity', async () => {
        await switchAccount()
        AGY_HOST_SELECTION.switchedMagpieAccount(args.target)
      })
    : switchAccount())
  return getMagpieAccounts()
}

export async function refreshMagpieAccountSignIns(): Promise<MagpieAccountsResponse> {
  await refreshMagpieAccounts()
  return getMagpieAccounts()
}

export async function getMagpieProviders(): Promise<MagpieProvidersResponse> {
  const providers = await listMagpieProviders()
  return { providers }
}

export async function getMagpieSessions(days?: number): Promise<MagpieSessionsResponse> {
  try {
    const result = await listMagpieSessions(days ?? 7)
    return {
      days: days ?? 7,
      available: result.summary !== null,
      message: result.message,
      summary: result.summary
    }
  } catch (cause) {
    return {
      days: days ?? 7,
      available: false,
      message: cause instanceof Error ? cause.message : String(cause),
      summary: null
    }
  }
}

export async function getMagpieLogs(lines?: number): Promise<MagpieLogsResponse> {
  return { lines: await readMagpieLogs(lines ?? 50) }
}
