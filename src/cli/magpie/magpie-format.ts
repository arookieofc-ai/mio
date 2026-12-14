import type {
  MagpieAgentSummary,
  MagpieAgentsResponse,
  MagpieGatewayControlPlaneInfo,
  MagpieModelsResponse,
  MagpieQuotaEntry,
  MagpieQuotasResponse,
  MagpieStatusSnapshot,
  MagpieUsageGroup,
  MagpieUsageSummary,
  MagpieWebControlPlaneInfo
} from '../../shared/magpie/magpie-types'

const NUMBER_FORMAT = new Intl.NumberFormat('en-US')

export function formatCount(value: number): string {
  return NUMBER_FORMAT.format(value)
}

export function formatCost(value: number): string {
  if (value === 0) {
    return '$0.00'
  }
  return value < 0.01 ? `$${value.toFixed(4)}` : `$${value.toFixed(2)}`
}

function formatMagpieServiceStatus(
  label: string,
  status: Pick<MagpieWebControlPlaneInfo, 'running' | 'managedByMio' | 'error'>,
  formatDetails: () => string[]
): string {
  return [
    `${label}: ${status.running ? 'running' : 'stopped'}`,
    ...formatDetails(),
    ...(status.running ? [status.managedByMio ? 'Managed by Mio' : 'Not managed by Mio'] : []),
    ...(status.error ? [`Error: ${status.error}`] : [])
  ].join('\n')
}

export function formatMagpieWeb(web: MagpieWebControlPlaneInfo): string {
  return formatMagpieServiceStatus('Web UI', web, () => [
    ...(web.url ? [`URL: ${web.url}`] : []),
    ...(web.pid !== null ? [`PID: ${web.pid}`] : []),
    ...(web.port !== null ? [`Port: ${web.port}`] : [])
  ])
}

export function formatMagpieGateway(gateway: MagpieGatewayControlPlaneInfo): string {
  return formatMagpieServiceStatus('Gateway', gateway, () => [
    ...(gateway.baseUrl ? [`URL: ${gateway.baseUrl}`] : []),
    ...(gateway.port !== null ? [`Port: ${gateway.port}`] : []),
    ...(gateway.pid !== null ? [`PID: ${gateway.pid}`] : []),
    ...(gateway.role ? [`Role: ${gateway.role}`] : [])
  ])
}

export function formatMagpieStatus(status: MagpieStatusSnapshot): string {
  const gatewayDetails = [
    `port ${status.gateway.configuredPort}`,
    ...(status.gateway.version ? [`version ${status.gateway.version}`] : []),
    ...(status.gateway.role ? [`role ${status.gateway.role}`] : []),
    ...(status.gateway.pid !== null ? [`pid ${status.gateway.pid}`] : []),
    status.gateway.managedByMio ? 'managed by Mio' : 'not managed by Mio',
    ...(status.gateway.error ? [`error: ${status.gateway.error}`] : [])
  ]
  return [
    `Gateway: ${status.gateway.reachable ? 'reachable' : 'unreachable'} at ${status.gateway.baseUrl} (${gatewayDetails.join(', ')})`,
    `CLI binary: ${status.binary.found && status.binary.path ? status.binary.path : 'not found'}`,
    ...formatMagpieWeb(status.web).split('\n')
  ].join('\n')
}

export function formatMagpieModels(response: MagpieModelsResponse, search?: string): string {
  const header = `Models at ${response.baseUrl}${search ? ` matching "${search}"` : ''}: ${response.models.length}`
  if (response.models.length === 0) {
    return `${header}\nNo models found.`
  }
  return [header, ...response.models.map(formatModelRow)].join('\n')
}

function formatModelRow(model: MagpieModelsResponse['models'][number]): string {
  const capabilities = [
    model.reasoning
      ? `reasoning${model.reasoningLevels.length > 0 ? `(${model.reasoningLevels.join(',')})` : ''}`
      : null,
    model.toolCall ? 'tools' : null,
    model.contextWindow !== null ? `context=${formatCount(model.contextWindow)}` : null,
    model.maxOutputTokens !== null ? `maxOutput=${formatCount(model.maxOutputTokens)}` : null,
    model.modalities.length > 0 ? `modalities=${model.modalities.join(',')}` : null
  ].filter((value): value is string => value !== null)
  return [
    model.id,
    ...(model.displayName && model.displayName !== model.id ? [model.displayName] : []),
    model.ownedBy ?? 'unknown',
    ...(capabilities.length > 0 ? [capabilities.join(' ')] : [])
  ].join('  ')
}

export function formatMagpieQuotas(response: MagpieQuotasResponse, provider?: string): string {
  const header = `${provider ? `Quotas for ${provider}` : 'Quotas'}: ${response.quotas.length}`
  if (response.quotas.length === 0) {
    return `${header}\nNo quotas reported.`
  }
  return [header, ...response.quotas.flatMap(formatQuotaEntry)].join('\n')
}

function formatQuotaEntry(entry: MagpieQuotaEntry): string[] {
  const details = [
    entry.kind,
    entry.plan ? `plan=${entry.plan}` : null,
    entry.balance ? `balance=${entry.balance}` : null,
    entry.user ? `user=${entry.user}` : null,
    entry.error ? `error: ${entry.error}` : null
  ].filter((value): value is string => value !== null)
  const lines = [[entry.provider, entry.name, ...details].join('  ')]
  for (const span of entry.windows) {
    const amount = span.unlimited
      ? 'unlimited'
      : (span.display ??
        `${formatCount(span.remaining)} remaining${span.limit !== null ? ` of ${formatCount(span.limit)}` : ''}`)
    lines.push(`  ${span.name}: ${amount}${span.resetsAt ? `, resets ${span.resetsAt}` : ''}`)
  }
  if (entry.until) {
    lines.push(`  until ${entry.until}`)
  }
  return lines
}

export function formatMagpieUsage(summary: MagpieUsageSummary): string {
  const lines = [
    `Usage ${summary.period}${summary.since ? ` since ${summary.since}` : ''}:`,
    `  Calls: ${formatCount(summary.calls)}  Errors: ${formatCount(summary.errors)}  Retries: ${formatCount(summary.retried)}  Canceled: ${formatCount(summary.canceled)}`,
    `  Tokens: input ${formatCount(summary.input)}  output ${formatCount(summary.output)}  cache read ${formatCount(summary.cacheRead)}  cache write ${formatCount(summary.cacheWrite)}  reasoning ${formatCount(summary.reasoning)}`,
    `  Estimated cost: ${formatCost(summary.cost)}${summary.unpriced > 0 ? ` (${formatCount(summary.unpriced)} unpriced calls)` : ''}`,
    `  Sessions: ${formatCount(summary.sessionCount)}`
  ]
  appendUsageGroups(lines, 'Models', summary.models)
  appendUsageGroups(lines, 'Agents', summary.agents)
  return lines.join('\n')
}

function appendUsageGroups(lines: string[], title: string, groups: MagpieUsageGroup[]): void {
  if (groups.length === 0) {
    return
  }
  lines.push(`  ${title}:`)
  for (const group of groups) {
    lines.push(
      `    ${group.id}  calls=${formatCount(group.calls)}  errors=${formatCount(group.errors)}  retried=${formatCount(group.retried)}  input=${formatCount(group.input)}  output=${formatCount(group.output)}  cost=${formatCost(group.cost)}`
    )
  }
}

const AGENT_EMPTY_CELL = '—'

export function formatMagpieAgents(response: MagpieAgentsResponse, connectedOnly = false): string {
  const header = connectedOnly
    ? `Connected agents: ${response.agents.length}`
    : `Agents: ${response.agents.length}`
  if (response.agents.length === 0) {
    return `${header}\n${connectedOnly ? 'No connected agents.' : 'No agents found.'}`
  }
  const headings = ['AGENT', 'STATE', 'MODEL', 'EFFORT', 'CONFIG']
  const rows = response.agents.map(agentRow)
  const widths = headings.map((heading, index) =>
    Math.max(heading.length, ...rows.map((row) => row[index].length))
  )
  const formatRow = (row: string[]): string =>
    row
      .map((cell, index) => (index === row.length - 1 ? cell : cell.padEnd(widths[index])))
      .join('  ')
  return [header, ...[headings, ...rows].map(formatRow)].join('\n')
}

function agentRow(agent: MagpieAgentSummary): string[] {
  return [
    agent.displayName || agent.agent,
    agent.connected ? 'connected' : 'disconnected',
    agent.model ?? AGENT_EMPTY_CELL,
    agent.effort ?? AGENT_EMPTY_CELL,
    agent.configPath ?? AGENT_EMPTY_CELL
  ]
}

export function formatMagpieAgentSet(
  response: MagpieAgentsResponse,
  agent: string,
  model: string,
  effort?: string
): string {
  const change = `Set ${agent} -> ${model}${effort ? ` (effort ${effort})` : ''}`
  return [change, formatMagpieAgents(response)].join('\n')
}

export function formatMagpieAgentDisconnect(response: MagpieAgentsResponse, agent: string): string {
  return [`Disconnected ${agent}`, formatMagpieAgents(response)].join('\n')
}
