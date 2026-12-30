import type {
  ClaudeAccountSelectedHandler,
  HostAccountPickCause
} from '../../../../shared/agent-accounts/managed-account-types'
import type { CodexAccountSelectionTarget } from '../../../../shared/agent-accounts/codex/codex-selection-lane'
import type { RuntimeStore } from '../../construction/runtime-store-contract'
import type { RuntimeAccountServices } from './runtime-account-snapshots'
import { markManualAccountSwitch } from '../../../../shared/settings/host-owned-settings'
import {
  getSelectedClaudeAccountIdInState,
  normalizeClaudeAccountSelectionTarget
} from '../../../claude-accounts/selection/runtime-selection'

import {
  selectRuntimeClaudeAccount,
  type ClaudeSelectionOptions
} from './runtime-claude-account-selection'

export type AccountSwitchStore = Pick<
  RuntimeStore,
  'onSettingsChanged' | 'getSettings' | 'updateSettings'
>
type ReadStore = (() => AccountSwitchStore | null) | undefined

function markSwitch(readStore: ReadStore, provider: 'claude' | 'codex') {
  const store = readStore?.()
  if (store) {
    store.updateSettings?.(markManualAccountSwitch(store.getSettings(), provider), {
      notifyListeners: true
    })
  }
}

export async function selectHostClaude(
  claudeAccounts: RuntimeAccountServices['claudeAccounts'],
  onSelected: ClaudeAccountSelectedHandler,
  store: ReadStore,
  accountId: string | null,
  options: ClaudeSelectionOptions
) {
  const before = claudeAccounts.listAccounts()
  const target = options.target ?? { runtime: 'host' }
  const result = await selectRuntimeClaudeAccount(claudeAccounts, onSelected, {
    ...options,
    accountId
  })
  if (
    normalizeClaudeAccountSelectionTarget(target).runtime === 'host' &&
    !options.answersAsk &&
    options.by !== 'automatic' &&
    getSelectedClaudeAccountIdInState(before, target) !==
      getSelectedClaudeAccountIdInState(result, target)
  ) {
    markSwitch(store, 'claude')
  }
  return result
}

export async function selectHostCodex(
  accounts: RuntimeAccountServices['codexAccounts'],
  store: ReadStore,
  accountId: string | null,
  target?: CodexAccountSelectionTarget,
  by: HostAccountPickCause = 'person'
) {
  const before = await accounts.listAccounts()
  const result = target
    ? await accounts.selectAccountForTarget(accountId, target, by)
    : await accounts.selectAccount(accountId, by)
  if (
    by !== 'automatic' &&
    (!target || target.runtime === 'host') &&
    before.activeAccountId !== result.activeAccountId
  ) {
    markSwitch(store, 'codex')
  }
  return result
}

export function selectClaudeForController(
  services: RuntimeAccountServices,
  onSelected: ClaudeAccountSelectedHandler,
  store: ReadStore,
  accountId: string | null,
  options: ClaudeSelectionOptions
) {
  return selectHostClaude(services.claudeAccounts, onSelected, store, accountId, options)
}

export function selectCodexForController(
  services: RuntimeAccountServices,
  store: ReadStore,
  accountId: string | null,
  target?: CodexAccountSelectionTarget
) {
  return selectHostCodex(services.codexAccounts, store, accountId, target)
}
