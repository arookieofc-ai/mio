type MagpieUsageTokenCounts = {
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
}

export type MagpieUsagePeriod = 'today' | 'week' | 'month' | 'all'

export type MagpieBinaryInfo = {
  found: boolean
  path: string | null
}

export type MagpieGatewayInfo = {
  configuredPort: number
  baseUrl: string
  reachable: boolean
  version: string | null
  error: string | null
  managedByMio: boolean
  role: string | null
  pid: number | null
}

export type MagpieGatewayControlPlaneInfo = {
  running: boolean
  managedByMio: boolean
  baseUrl: string | null
  port: number | null
  pid: number | null
  role: string | null
  error: string | null
}

export type MagpieWebControlPlaneInfo = {
  running: boolean
  managedByMio: boolean
  url: string | null
  port: number | null
  pid: number | null
  error: string | null
}

export type MagpieStatusSnapshot = {
  binary: MagpieBinaryInfo
  gateway: MagpieGatewayInfo
  web: MagpieWebControlPlaneInfo
}

export type MagpieAgentSummary = {
  agent: string
  displayName: string
  model: string | null
  effort: string | null
  configPath: string | null
  connected: boolean
}

export type MagpieAgentsResponse = {
  agents: MagpieAgentSummary[]
}

export type MagpieProfileAgentSnapshot = {
  agent: string
  model: string
}

export type MagpieProfileSummary = {
  name: string
  agents: MagpieProfileAgentSnapshot[]
  extraAgents: number
  libraryServers: number
  summary: string | null
}

export type MagpieProfilesResponse = {
  profiles: MagpieProfileSummary[]
}

export type MagpieRoutingGroupMember = {
  id: string
  available: boolean
  note: string | null
}

export type MagpieRoutingGroup = {
  name: string
  id: string
  strategy: string | null
  rules: number | null
  readyMembers: number
  totalMembers: number
  members: MagpieRoutingGroupMember[]
  activeAgents: string[]
}

export type MagpieGroupsResponse = {
  groups: MagpieRoutingGroup[]
  hiddenGroupIds?: string[]
}

export type MagpieSyncResponse = {
  output: string
}

export type MagpieModelSummary = {
  id: string
  displayName: string
  ownedBy: string | null
  magpieLabel: string | null
  reasoning: boolean
  reasoningLevels: string[]
  contextWindow: number | null
  maxOutputTokens: number | null
  toolCall: boolean
  modalities: string[]
}

export type MagpieModelsResponse = {
  baseUrl: string
  models: MagpieModelSummary[]
}

export type MagpieQuotaSpan = {
  name: string
  used: number
  remaining: number
  unlimited?: boolean
  resetsAt: string | null
  display: string | null
  amount: number | null
  limit: number | null
  unit: string | null
  pool: string | null
}

export type MagpieQuotaEntry = {
  provider: string
  name: string
  kind: string | null
  plan: string | null
  user: string | null
  balance: string | null
  error: string | null
  windows: MagpieQuotaSpan[]
  until: string | null
  readAt: string | null
  lastServedAt: string | null
  last: boolean
}

export type MagpieQuotasResponse = {
  quotas: MagpieQuotaEntry[]
}

export type MagpieUsageGroup = MagpieUsageTokenCounts & {
  id: string
  provider: string | null
  model: string | null
  calls: number
  errors: number
  retried: number
  reasoning: number
  cost: number
}

export type MagpieUsageSummary = MagpieUsageTokenCounts & {
  period: string
  since: string | null
  calls: number
  errors: number
  retried: number
  canceled: number
  reasoning: number
  cost: number
  unpriced: number
  sessionCount: number
  models: MagpieUsageGroup[]
  agents: MagpieUsageGroup[]
  accounts: MagpieUsageGroup[]
}

export type MagpieAccountQuotaWindow = {
  name: string
  used: number | null
  remaining: number | null
  resetsAt: string | null
  display: string | null
  unit: string | null
}

export type MagpieSubscriptionAccount = {
  agent: string
  user: string
  plan: string | null
  active: boolean
  on: boolean
  windows: MagpieAccountQuotaWindow[]
  readAt: string | null
}

export type MagpieAccountsResponse = {
  accounts: MagpieSubscriptionAccount[]
}

export type MagpieProviderSummary = {
  name: string
  id: string
  custom: boolean
  host: string | null
  /** Redacted sign-in identity (email, username or the bare words "API key"); never key material. */
  signedInAs: string | null
  enabled: boolean
  activeModels: number | null
  totalModels: number | null
  modelsFetchedAtHint: string | null
  activeAgents: string[]
}

export type MagpieProvidersResponse = {
  providers: MagpieProviderSummary[]
}

export type MagpieSessionsDay = MagpieUsageTokenCounts & {
  date: string
  cost: number
  active: number
}

export type MagpieSessionsModel = MagpieUsageTokenCounts & {
  name: string
  cost: number
}

export type MagpieSessionsSummary = MagpieUsageTokenCounts & {
  from: string | null
  to: string | null
  cost: number
  active: number
  daysUsed: number
  unpriced: string[]
  days: MagpieSessionsDay[]
  models: MagpieSessionsModel[]
}

export type MagpieSessionsResponse = {
  days: number
  available: boolean
  message: string | null
  summary: MagpieSessionsSummary | null
}

export type MagpieLogsResponse = {
  lines: string[]
}

export * from './magpie-mutation-types'
