import type {
  ProviderRateLimits,
  RateLimitState
} from '../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { isCodexAuthError } from '../../../../shared/agent-accounts/codex/codex-auth-errors'
import { normalizeCodexRuntimeSelection } from '../../../codex-accounts/account-management/runtime-selection'
import { normalizeClaudeRuntimeSelection } from '../../../claude-accounts/selection/runtime-selection'
import { AGY_HOST_SELECTION } from '../../../antigravity/agy-account-selection'
import { getAntigravityAccountService } from '../../../antigravity/native-account-host'
import { antigravitySignInHoldsNativeLogin } from '../../../antigravity/antigravity-chat-sign-in'
import type { RuntimeStore } from '../../construction/runtime-store-contract'
import type { RuntimeAccountController } from '../../agent-session/environment/runtime-account-controller'
import type { TerminalAccountDeps, TerminalAccountRoster } from './terminal-account-switch'

function unavailable(reading: ProviderRateLimits | null | undefined, now: number): boolean {
  if (!reading) {
    return false
  }
  if (
    isCodexAuthError(reading.error) ||
    ['missing-credentials', 'stale-token', 'no-subscription'].includes(
      reading.usageMetadata?.failureKind ?? ''
    )
  ) {
    return true
  }
  return [reading.session, reading.weekly, reading.monthly, reading.fableWeekly].some(
    (window) => window && window.usedPercent >= 100 && (!window.resetsAt || window.resetsAt > now)
  )
}

function accountUnavailable(
  state: RateLimitState,
  provider: 'claude' | 'codex',
  id: string,
  now: number
): boolean {
  const active = state[provider]
  const metadata = active?.usageMetadata
  const reading = metadata?.readingAccount ?? metadata?.authFailureAccount
  if (reading?.runtime === 'host' && reading.accountId === id) {
    return unavailable(active, now)
  }
  const inactive =
    provider === 'claude' ? state.inactiveClaudeAccounts : state.inactiveCodexAccounts
  return unavailable(inactive.find((entry) => entry.accountId === id)?.rateLimits, now)
}

async function agyRoster(): Promise<TerminalAccountRoster | null> {
  if (antigravitySignInHoldsNativeLogin()) {
    return null
  }
  const service = await getAntigravityAccountService({ runtime: 'host' })
  const state = await service.listAccounts()
  if (!state.activeAccountId || state.activeAccountId !== state.selectedAccountId) {
    return null
  }
  const method = state.currentAccount?.authMethod
  return {
    selected: state.activeAccountId,
    accounts: state.accounts.flatMap(({ id, subject, email, authMethod }) => {
      const identity = subject || email?.toLowerCase()
      return identity && method && authMethod === method
        ? [{ id, identity, unavailable: false }]
        : []
    })
  }
}

export function terminalAccountDeps(
  controller: RuntimeAccountController,
  settings: () => ReturnType<RuntimeStore['getSettings']> | undefined,
  forgetLogin: () => void
): TerminalAccountDeps {
  return {
    now: Date.now,
    selected: (provider) => {
      const saved = settings()
      if (!saved || !controller.usageRateLimits()) {
        return undefined
      }
      if (provider === 'antigravity') {
        return AGY_HOST_SELECTION.target() || undefined
      }
      return provider === 'codex'
        ? normalizeCodexRuntimeSelection(saved).host
        : normalizeClaudeRuntimeSelection(saved).host
    },
    roster: async (provider) => {
      const service = controller.usageRateLimits()
      if (!service) {
        return null
      }
      if (provider === 'antigravity') {
        return agyRoster()
      }
      const accounts: TerminalAccountRoster['accounts'] = []
      if (provider === 'codex') {
        const snapshot = await controller.getCodexTerminalSwitchAccounts()
        const state = service.getState()
        const system = snapshot.systemDefault
        if (system?.authKind === 'oauth' && system.email) {
          accounts.push({ id: null, identity: system.email.toLowerCase(), unavailable: false })
        }
        for (const account of snapshot.accounts) {
          accounts.push({
            id: account.id,
            identity: account.email.toLowerCase(),
            unavailable: accountUnavailable(state, provider, account.id, Date.now())
          })
        }
        return { selected: snapshot.activeAccountId, accounts }
      }
      const snapshot = controller.getClaudeAccountsSnapshot()
      const state = service.getState()
      if (snapshot.systemDefaultEmail && snapshot.systemDefaultHome) {
        accounts.push({
          id: null,
          identity: snapshot.systemDefaultEmail.toLowerCase(),
          unavailable: false
        })
      }
      for (const account of snapshot.accounts) {
        if (
          account.managedAuthRuntime !== 'wsl' &&
          account.authMethod === 'subscription-oauth' &&
          !account.apiAccount &&
          !account.mismatchedLogin &&
          !account.needsSignIn &&
          !account.runsOnSystemDefault &&
          account.home
        ) {
          accounts.push({
            id: account.id,
            identity: account.email.toLowerCase(),
            unavailable: accountUnavailable(state, provider, account.id, Date.now())
          })
        }
      }
      return { selected: snapshot.activeAccountId, accounts }
    },
    select: async (provider, target, current) => {
      if (provider !== 'antigravity') {
        await controller.selectForTerminal(provider, target, current)
        return
      }
      const service = await getAntigravityAccountService({ runtime: 'host' })
      const guard = () => {
        if (!current() || antigravitySignInHoldsNativeLogin()) {
          throw new Error('terminal_switch_superseded')
        }
      }
      guard()
      const state = await service.selectAccount(target, forgetLogin, guard)
      if (state.activeAccountId === target && state.selectedAccountId === target) {
        AGY_HOST_SELECTION.prepared({ key: target, target })
      }
    }
  }
}
