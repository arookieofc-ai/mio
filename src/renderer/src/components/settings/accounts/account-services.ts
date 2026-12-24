import {
  managedDataAccountProviders,
  isApiProfile,
  isProviderApiAccount,
  isNativeCliAccountProvider,
  type ManagedDataAccountSummary,
  type ManagedDataRoster
} from '../../../../../shared/agent-accounts/managed-account-types'
import {
  getObservedAccountPlan,
  getObservedCodexAccountPlan
} from '@/lib/provider-accounts/observed-account-plans'
import {
  getProviderAccountRuntime,
  providerAccountIsActiveInView
} from '../../provider-accounts/provider-account-visibility'
import type { AccountsPaneSectionModel } from './accounts-pane-types'
import { apiAgents } from '../../../../../shared/rpc-contract/accounts/api-service'

export type AccountTab = 'login' | 'api'
export type DataRoster = ManagedDataRoster
export const primaryServices = ['codex', 'claude', 'devin', 'grok', 'copilot', 'opencode', 'gemini']
export const apiServices = [...apiAgents, 'devin']

const serviceNames = new Map([
  ['codex', 'Codex'],
  ['claude', 'Claude Code'],
  ['devin', 'Devin'],
  ['grok', 'Grok'],
  ['copilot', 'GitHub Copilot'],
  ['opencode', 'OpenCode'],
  ['gemini', 'Gemini'],
  ['antigravity', 'Antigravity'],
  ['cursor', 'Cursor'],
  ['zcode', 'ZCode'],
  ['qoder', 'Qoder'],
  ['qoder-cn', 'Qoder CN'],
  ['qoder-team', 'Qoder Team'],
  ['trae-cn', 'TRAE CN'],
  ['trae-global', 'TRAE Global'],
  ['workbuddy', 'WorkBuddy'],
  ['workbuddy-ai', 'WorkBuddy AI'],
  ['zed', 'Zed'],
  ['mistral-vibe', 'Mistral Vibe'],
  ['deepaicode', 'DeepAI Code'],
  ['muse-web', 'Muse Web'],
  ['factory', 'Factory'],
  ['kiro', 'Kiro'],
  ['mimo-app', 'MiMo'],
  ['commandcode-plan', 'CommandCode'],
  ['chatgpt-api', 'ChatGPT API'],
  ['qwenwork', 'Qwen Work'],
  ['qwenwork-enterprise', 'Qwen Work Enterprise'],
  ['agy-acp', 'Antigravity ACP'],
  ['agy-cli', 'Antigravity CLI']
])

const serviceAliases = new Map([
  ['github-copilot', 'copilot'],
  ['google', 'gemini'],
  ['chatgpt', 'codex'],
  ['openai', 'codex'],
  ['anthropic', 'claude'],
  ['xai', 'grok']
])
export const accountServiceKeywords = [...serviceNames.values(), ...serviceAliases.keys()]

export function accountServiceForSearch(term: string): string | undefined {
  const alias = serviceAliases.get(term)
  if (alias) {
    return alias
  }
  return [...serviceNames.keys()].find(
    (id) => id.includes(term) || serviceName(id).toLowerCase().includes(term)
  )
}

export function serviceId(integration: string): string {
  if (integration === 'github-copilot') {
    return 'copilot'
  }
  if (integration === 'google') {
    return 'gemini'
  }
  return integration
}

export function serviceName(id: string): string {
  if (id === 'api') {
    return 'API'
  }
  const key = serviceId(id.replace(/^plugin:/, ''))
  return serviceNames.get(key) ?? key
}

export function profileService(account: ManagedDataAccountSummary): string {
  if (isApiProfile(account) || account.integrations.length !== 1) {
    return 'opencode'
  }
  const id = serviceId(account.integrations[0])
  if (
    isNativeCliAccountProvider(id) ||
    ['codex', 'claude', 'devin', 'xai', 'gemini'].includes(id) ||
    !/^[a-z0-9][a-z0-9._-]{0,89}$/i.test(id)
  ) {
    return 'opencode'
  }
  return account.magpieSourceId || serviceNames.has(id) ? id : 'opencode'
}

export type ServiceEntry = {
  id: string
  label: string
  search: string
  pending: boolean
  active: boolean
  tab: AccountTab
}

export type AccountService = {
  id: string
  entries: ServiceEntry[]
}

export function accountServices(
  model: AccountsPaneSectionModel,
  data: DataRoster
): AccountService[] {
  const services = new Map<string, AccountService>()
  function service(id: string): AccountService {
    const current = services.get(id)
    if (current) {
      return current
    }
    const next = { id, entries: [] }
    services.set(id, next)
    return next
  }
  for (const id of serviceNames.keys()) {
    service(id)
  }
  for (const provider of ['codex', 'claude'] as const) {
    const codex = provider === 'codex'
    const accounts = codex ? model.visibleCodexAccounts : model.visibleClaudeAccounts
    for (const account of accounts) {
      const slot = getProviderAccountRuntime(account)
      const active = providerAccountIsActiveInView(
        account,
        codex ? model.codexAccounts : model.claudeAccounts,
        model.accountRuntime,
        model.accountVisibilityOptions
      )
      const plan =
        'authMethod' in account
          ? getObservedAccountPlan(model.claudeAccountPlans, account.id, slot)
          : getObservedCodexAccountPlan(model.codexAccountPlans, account, slot)
      const api = isProviderApiAccount(account)
      service(provider).entries.push({
        id: account.id,
        label: account.displayName || account.email,
        search: [
          account.email,
          account.displayName,
          'authMethod' in account ? account.organizationName : account.workspaceLabel,
          plan
        ].join(' '),
        active,
        pending:
          !api &&
          ('authMethod' in account
            ? !!account.needsSignIn
            : active && !!model.activeCodexAuthWarning),
        tab: api ? 'api' : 'login'
      })
    }
  }
  for (const provider of managedDataAccountProviders) {
    const state = data[provider]
    for (const account of state?.accounts ?? []) {
      const id = provider === 'opencode' ? profileService(account) : provider
      service(id).entries.push({
        id: account.id,
        label: account.label,
        search: [account.label, ...account.integrations].join(' '),
        active: account.id === state?.activeAccountId,
        pending: !!account.needsSignIn,
        tab: isApiProfile(account) ? 'api' : 'login'
      })
    }
  }
  return [...services.values()]
}

export function matchingEntries(
  service: AccountService,
  tab: AccountTab,
  query: string,
  pending: boolean
): ServiceEntry[] {
  const term = query.trim().toLowerCase()
  const matchesName =
    serviceName(service.id).toLowerCase().includes(term) ||
    service.id.includes(term) ||
    serviceAliases.get(term) === service.id
  return service.entries.filter(
    (entry) =>
      entry.tab === tab &&
      (!pending || entry.pending) &&
      (matchesName || entry.search.toLowerCase().includes(term))
  )
}

export function accountView(
  sectionId: string | undefined,
  search: string
): { tab: AccountTab; id: string } {
  const term = search.trim().toLowerCase()
  if (term && !/^chatgpt[ -]api$/.test(term) && /api|密钥|minimax|open.?code go|glm/.test(term)) {
    const id = /claude|anthropic/.test(term)
      ? 'claude'
      : /open.?code|minimax|glm/.test(term)
        ? 'opencode'
        : 'codex'
    return { tab: 'api', id }
  }
  const match = term && accountServiceForSearch(term)
  if (match) {
    return { tab: 'login', id: match }
  }
  const id = sectionId?.replace(/^accounts-/, '')
  if (id && ['minimax', 'opencode-go', 'zcode'].includes(id)) {
    return { tab: 'api', id: 'opencode' }
  }
  return { tab: 'login', id: id && accountServiceForSearch(id) === id ? id : 'codex' }
}
