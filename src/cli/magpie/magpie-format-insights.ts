import type {
  MagpieAccountsResponse,
  MagpieAccountQuotaWindow,
  MagpieLogsResponse,
  MagpieProvidersResponse,
  MagpieSessionsResponse,
  MagpieSessionsSummary,
  MagpieSubscriptionAccount
} from '../../shared/magpie/magpie-types'
import { formatCount, formatCost } from './magpie-format'

function formatAccountWindow(window: MagpieAccountQuotaWindow): string {
  const amount =
    window.display ??
    (window.remaining !== null
      ? `${formatCount(window.remaining)} remaining`
      : window.used !== null
        ? `${formatCount(window.used)} used`
        : null)
  const label = amount
    ? `${window.name}: ${amount}${window.unit ? ` ${window.unit}` : ''}`
    : window.name
  const reset = window.resetsAt ? `, resets ${window.resetsAt}` : ''
  return `  ${label ?? ''}${reset}`
}

function formatAccountRow(account: MagpieSubscriptionAccount): string[] {
  const details = [
    account.plan ? `plan=${account.plan}` : null,
    account.active ? 'active' : 'inactive',
    account.on ? 'on' : 'off'
  ].filter((value): value is string => value !== null)
  const lines = [[account.agent, account.user, ...details].join('  ')]
  for (const window of account.windows) {
    lines.push(formatAccountWindow(window))
  }
  return lines
}

export function formatMagpieAccounts(response: MagpieAccountsResponse): string {
  const header = `Accounts: ${response.accounts.length}`
  if (response.accounts.length === 0) {
    return `${header}\nNo accounts found.`
  }
  return [header, ...response.accounts.flatMap(formatAccountRow)].join('\n')
}

export function formatMagpieAccountSwitch(
  response: MagpieAccountsResponse,
  agent: string,
  target: string
): string {
  return [`Switched ${agent} -> ${target}`, formatMagpieAccounts(response)].join('\n')
}

export function formatMagpieAccountRefresh(response: MagpieAccountsResponse): string {
  return ['Refreshed account sign-ins', formatMagpieAccounts(response)].join('\n')
}

export function formatMagpieProviders(response: MagpieProvidersResponse): string {
  const header = `Providers: ${response.providers.length}`
  if (response.providers.length === 0) {
    return `${header}\nNo providers found.`
  }
  const rows = response.providers.map((provider) => {
    const models =
      provider.activeModels !== null && provider.totalModels !== null
        ? `models=${provider.activeModels}/${provider.totalModels}`
        : provider.totalModels !== null
          ? `models=${provider.totalModels}`
          : null
    const details = [
      provider.name !== provider.id ? provider.name : null,
      provider.host ? `host=${provider.host}` : null,
      provider.signedInAs ? `as=${provider.signedInAs}` : 'signed out',
      provider.enabled ? 'enabled' : 'disabled',
      provider.custom ? 'custom' : null,
      models,
      provider.modelsFetchedAtHint ? `fetched=${provider.modelsFetchedAtHint}` : null,
      provider.activeAgents.length > 0 ? `agents=${provider.activeAgents.join(',')}` : null
    ].filter((value): value is string => value !== null)
    return [provider.id, ...details].join('  ')
  })
  return [header, ...rows].join('\n')
}

function formatSessionsSummary(lines: string[], summary: MagpieSessionsSummary): void {
  const range =
    summary.from && summary.to ? `${summary.from} .. ${summary.to}` : 'no recorded range'
  lines.push(
    `  Range: ${range}`,
    `  Tokens: input ${formatCount(summary.input)}  output ${formatCount(summary.output)}  cache read ${formatCount(summary.cacheRead)}  cache write ${formatCount(summary.cacheWrite)}`,
    `  Estimated cost: ${formatCost(summary.cost)}${summary.unpriced.length > 0 ? ` (${summary.unpriced.length} unpriced models)` : ''}`,
    `  Active days: ${formatCount(summary.daysUsed)} of ${formatCount(summary.active)}`
  )
  if (summary.models.length > 0) {
    lines.push('  Top models:')
    for (const model of summary.models.slice(0, 5)) {
      lines.push(
        `    ${model.name}  input=${formatCount(model.input)}  output=${formatCount(model.output)}  cost=${formatCost(model.cost)}`
      )
    }
  }
}

export function formatMagpieSessions(response: MagpieSessionsResponse): string {
  const header = `Sessions over ${response.days} day${response.days === 1 ? '' : 's'}:`
  if (!response.available || response.summary === null) {
    const notice = response.message ?? 'Session usage is unavailable.'
    return `${header}\n  Unavailable: ${notice}`
  }
  const lines = [header]
  formatSessionsSummary(lines, response.summary)
  return lines.join('\n')
}

export function formatMagpieLogs(response: MagpieLogsResponse): string {
  return response.lines.length > 0 ? response.lines.join('\n') : 'No log lines.'
}
