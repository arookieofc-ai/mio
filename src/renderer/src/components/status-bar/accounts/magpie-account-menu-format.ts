import { useAppStore } from '@/store/index'
import { MAGPIE_ACCOUNTS_SECTION_ID } from '@/components/settings/magpie/magpie-search'
import type { UsagePercentageDisplay } from '../../../../../shared/agent-usage/display/usage-percentage-display'
import type {
  MagpieAccountQuotaWindow,
  MagpieSubscriptionAccount
} from '../../../../../shared/magpie/magpie-types'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'

export type MagpieAccountDisplay = {
  target: string
  label: string
  detail: string | null
}

const MAGPIE_AGENT_ALIASES: Readonly<Record<string, readonly string[]>> = {
  antigravity: ['antigravity', 'agy-acp', 'agy-cli']
}

const MAGPIE_AGENT_LABELS: Readonly<Record<string, string>> = {
  claude: 'Claude',
  codex: 'Codex',
  antigravity: 'Antigravity',
  'agy-acp': 'Antigravity',
  'agy-cli': 'Antigravity',
  copilot: 'Copilot',
  devin: 'Devin',
  workbuddy: 'WorkBuddy',
  'workbuddy-ai': 'WorkBuddy AI',
  qoder: 'Qoder',
  zed: 'Zed',
  gemini: 'Gemini',
  'opencode-zen-free': 'OpenCode Zen Free',
  'trae-cn': 'Trae CN',
  'trae-global': 'Trae Global',
  deepaicode: 'DeepAI Code',
  'mistral-vibe': 'Mistral Vibe',
  openkodo: 'OpenKodo'
}

export type MagpieAgentAccountGroup = {
  agent: string
  displayName: string
  accounts: MagpieSubscriptionAccount[]
  activeAccount: MagpieSubscriptionAccount
}

export function magpieAgentMatchesProvider(accountAgent: string, provider: string): boolean {
  const normalizedAccount = accountAgent.trim().toLowerCase()
  const normalizedProvider = provider.trim().toLowerCase()
  if (normalizedAccount === normalizedProvider) {
    return true
  }
  const aliases = MAGPIE_AGENT_ALIASES[normalizedProvider]
  return aliases ? aliases.includes(normalizedAccount) : false
}

export function formatMagpieAgentDisplayName(agent: string): string {
  const normalized = agent.trim().toLowerCase()
  const known = MAGPIE_AGENT_LABELS[normalized]
  if (known) {
    return known
  }
  return agent
    .trim()
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ')
}

export function getMagpieWindowUsedPercent(window: MagpieAccountQuotaWindow): number | null {
  const rawUsed =
    window.used !== null && Number.isFinite(window.used)
      ? window.used
      : window.remaining !== null && Number.isFinite(window.remaining)
        ? 100 - window.remaining
        : null
  if (rawUsed === null) {
    return null
  }
  return Math.max(0, Math.min(100, rawUsed))
}

export function groupMagpieAccountsByAgent(
  accounts: readonly MagpieSubscriptionAccount[],
  excludedProviders: readonly string[] = []
): MagpieAgentAccountGroup[] {
  const buckets = new Map<string, MagpieSubscriptionAccount[]>()
  for (const account of accounts) {
    const key = account.agent.trim().toLowerCase()
    if (!key) {
      continue
    }
    if (excludedProviders.some((provider) => magpieAgentMatchesProvider(key, provider))) {
      continue
    }
    const list = buckets.get(key)
    if (list) {
      list.push(account)
    } else {
      buckets.set(key, [account])
    }
  }
  const groups: MagpieAgentAccountGroup[] = []
  for (const list of buckets.values()) {
    const activeAccount = list.find((item) => item.active) ?? list[0]
    groups.push({
      agent: activeAccount.agent,
      displayName: formatMagpieAgentDisplayName(activeAccount.agent),
      accounts: list,
      activeAccount
    })
  }
  return groups
}

export function filterMagpieAccountsForAgent(
  accounts: readonly MagpieSubscriptionAccount[],
  agent: string
): MagpieSubscriptionAccount[] {
  return accounts.filter((account) => magpieAgentMatchesProvider(account.agent, agent))
}

export function parseMagpieAccountDisplay(
  account: Pick<MagpieSubscriptionAccount, 'user' | 'plan'>
): MagpieAccountDisplay {
  const parts = account.user
    .split('·')
    .map((part) => part.trim())
    .filter((part) => part.length > 0)
  const primary = parts[0] ?? account.user.trim()
  const detailParts = parts.slice(1)
  const normalizedPlan = account.plan?.trim()
  if (
    normalizedPlan &&
    !detailParts.some((part) => part.toLowerCase() === normalizedPlan.toLowerCase())
  ) {
    detailParts.push(normalizedPlan)
  }
  return {
    target: primary,
    label: primary,
    detail: detailParts.length > 0 ? detailParts.join(' · ') : null
  }
}

export function formatMagpieWindowSummary(
  windows: readonly MagpieAccountQuotaWindow[],
  display: UsagePercentageDisplay
): string | null {
  const formatted: string[] = []
  for (const window of windows) {
    const rawPercent =
      display === 'used'
        ? (window.used ?? (window.remaining !== null ? 100 - window.remaining : null))
        : (window.remaining ?? (window.used !== null ? 100 - window.used : null))
    if (rawPercent === null || !Number.isFinite(rawPercent)) {
      continue
    }
    const clamped = Math.max(0, Math.min(100, Math.round(rawPercent)))
    formatted.push(`${window.name} ${clamped}%`)
    if (formatted.length >= 2) {
      break
    }
  }
  return formatted.length > 0 ? formatted.join(' · ') : null
}

export function openMagpieAccountsSettings(hostScope: RuntimeClientTarget): void {
  const { openSettingsTarget, openSettingsPage } = useAppStore.getState()
  openSettingsTarget({
    pane: 'magpie',
    repoId: null,
    sectionId: MAGPIE_ACCOUNTS_SECTION_ID,
    hostScope
  })
  openSettingsPage()
}
