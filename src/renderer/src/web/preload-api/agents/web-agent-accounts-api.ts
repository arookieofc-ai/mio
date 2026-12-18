import { translate } from '@/i18n/i18n'
import { requireWslAccountDistro } from '@/lib/provider-accounts/account-runtime-label'
import { installWindowVisibilityInterval } from '@/lib/window-activity/window-visibility-interval'
import type { PreloadApi } from '../../../../../shared/desktop-api/api-types'
import type {
  ClaudeRateLimitAccountsState,
  CodexRateLimitAccountsState
} from '../../../../../shared/agent-accounts/managed-account-types'
import { callRuntimeResult } from '../../runtime/client/web-runtime-calls'
import { requireActiveEnvironmentOrNull } from '../../runtime/client/web-runtime-session'
import { fetchAccountsSnapshot } from './web-rate-limits-api'
import { renameUnsupportedOnOldHost } from '@/runtime/provider-accounts/observations/runtime-provider-accounts-client'

export {
  createMiniMaxCredentialsApi,
  createOpenCodeGoCredentialsApi,
  createZcodePlanCredentialsApi
} from './web-provider-credentials-api'

export function createCursorAccountsApi(): NonNullable<Partial<PreloadApi>['cursorAccounts']> {
  // Cursor auth is host-owned and unreadable here; claiming signed-out would contradict the host-provided usage meter.
  return {
    getStatus: () =>
      Promise.resolve({
        signedIn: false,
        email: null,
        displayName: null,
        credentialSource: null,
        planType: null,
        tokenFresh: false,
        error: translate(
          'auto.components.web.preloadApi.cursorAccounts.hostOnly',
          'Cursor sign-in details are only readable on the computer running Mio.'
        )
      })
  }
}

export function createGrokAccountsApi(): NonNullable<Partial<PreloadApi>['grokAccounts']> {
  const unsigned = {
    signedIn: false,
    email: null,
    teamId: null,
    tokenFresh: false,
    error: null
  }
  return {
    getStatus: () => Promise.resolve(unsigned)
  }
}

// Why: select/remove await provider usage refreshes on the server; give an applied switch room.
const ACCOUNT_MUTATION_TIMEOUT_MS = 30_000
const ACCOUNT_LOGIN_TIMEOUT_MS = 300_000
const SIGN_IN_LINK_WAIT_TIMEOUT_MS = 60_000
const CODEX_LOGIN_URL_POLL_MS = 750

const codexPendingUrlListeners = new Set<(url: string | null) => void>()
let stopCodexPendingUrlPoll: (() => void) | null = null
let lastObservedCodexPendingUrl: string | null | undefined

async function pollCodexPendingLoginUrl(): Promise<string | null> {
  if (!requireActiveEnvironmentOrNull()) {
    return null
  }
  const result = await callRuntimeResult<{ url: string | null }>(
    'accounts.getCodexPendingLoginUrl',
    null,
    ACCOUNT_MUTATION_TIMEOUT_MS
  ).catch(() => ({ url: null }))
  const nextUrl = result.url ?? null
  if (lastObservedCodexPendingUrl !== nextUrl) {
    lastObservedCodexPendingUrl = nextUrl
    for (const listener of codexPendingUrlListeners) {
      listener(nextUrl)
    }
  }
  return nextUrl
}

function subscribeCodexPendingLoginUrl(callback: (url: string | null) => void): () => void {
  codexPendingUrlListeners.add(callback)
  if (!stopCodexPendingUrlPoll) {
    stopCodexPendingUrlPoll = installWindowVisibilityInterval({
      intervalMs: CODEX_LOGIN_URL_POLL_MS,
      slowWhileUnfocused: true,
      run: () => {
        void pollCodexPendingLoginUrl()
      }
    })
  }
  void pollCodexPendingLoginUrl()
  return () => {
    codexPendingUrlListeners.delete(callback)
    if (codexPendingUrlListeners.size === 0 && stopCodexPendingUrlPoll) {
      stopCodexPendingUrlPoll()
      stopCodexPendingUrlPoll = null
      lastObservedCodexPendingUrl = undefined
    }
  }
}

export function createClaudeAccountsApi(): PreloadApi['claudeAccounts'] {
  return {
    list: async () => (await fetchAccountsSnapshot(false)).claude,
    add: (args) =>
      callRuntimeResult<ClaudeRateLimitAccountsState>(
        'accounts.addClaude',
        args ?? {},
        ACCOUNT_LOGIN_TIMEOUT_MS
      ),
    cancelPendingLogin: () =>
      callRuntimeResult<{ canceled: boolean }>(
        'accounts.cancelClaudePendingLogin',
        null,
        ACCOUNT_MUTATION_TIMEOUT_MS
      ).then((res) => res.canceled),
    reauthenticate: ({ accountId, copyLink }) =>
      callRuntimeResult<ClaudeRateLimitAccountsState>(
        'accounts.reauthenticateClaude',
        { accountId, ...(copyLink === undefined ? {} : { copyLink }) },
        ACCOUNT_LOGIN_TIMEOUT_MS
      ),
    waitForSignInLink: () =>
      callRuntimeResult<{ url: string | null }>(
        'accounts.waitForClaudeSignInLink',
        null,
        SIGN_IN_LINK_WAIT_TIMEOUT_MS
      )
        .then((res) => res.url)
        .catch(() => null),
    remove: ({ accountId }) =>
      callRuntimeResult<ClaudeRateLimitAccountsState>(
        'accounts.removeClaude',
        { accountId },
        ACCOUNT_MUTATION_TIMEOUT_MS
      ),
    rename: ({ accountId, displayName }) =>
      callRuntimeResult<ClaudeRateLimitAccountsState>(
        'accounts.renameClaude',
        { accountId, displayName },
        ACCOUNT_MUTATION_TIMEOUT_MS
      ).catch((error: unknown) => {
        throw renameUnsupportedOnOldHost(error, null)
      }),
    select: ({ accountId, runtime, wslDistro }) => {
      if (runtime === 'wsl' && accountId === null) {
        return callRuntimeResult<ClaudeRateLimitAccountsState>(
          'accounts.selectClaudeForTarget',
          {
            accountId,
            target: { runtime, wslDistro: requireWslAccountDistro(wslDistro) },
            movesRunningSessions: true
          },
          ACCOUNT_MUTATION_TIMEOUT_MS
        )
      }
      return callRuntimeResult<ClaudeRateLimitAccountsState>(
        'accounts.selectClaude',
        // This window's switcher moves running sessions itself; the host window must not too.
        { accountId, movesRunningSessions: true },
        ACCOUNT_MUTATION_TIMEOUT_MS
      )
    }
  }
}

export function createCodexAccountsApi(): PreloadApi['codexAccounts'] {
  return {
    list: async () => (await fetchAccountsSnapshot(false)).codex,
    add: (args) =>
      callRuntimeResult<CodexRateLimitAccountsState>(
        'accounts.addCodex',
        args ?? {},
        ACCOUNT_LOGIN_TIMEOUT_MS
      ),
    cancelPendingLogin: () =>
      callRuntimeResult<{ canceled: boolean }>(
        'accounts.cancelCodexPendingLogin',
        null,
        ACCOUNT_MUTATION_TIMEOUT_MS
      ).then((res) => res.canceled),
    getPendingLoginUrl: () => pollCodexPendingLoginUrl(),
    onPendingLoginUrlChanged: subscribeCodexPendingLoginUrl,
    reauthenticate: ({ accountId, activateIfSelectionWasEmpty }) =>
      callRuntimeResult<CodexRateLimitAccountsState>(
        'accounts.reauthenticateCodex',
        {
          accountId,
          ...(activateIfSelectionWasEmpty === undefined ? {} : { activateIfSelectionWasEmpty })
        },
        ACCOUNT_LOGIN_TIMEOUT_MS
      ),
    remove: ({ accountId }) =>
      callRuntimeResult<CodexRateLimitAccountsState>(
        'accounts.removeCodex',
        { accountId },
        ACCOUNT_MUTATION_TIMEOUT_MS
      ),
    rename: ({ accountId, displayName }) =>
      callRuntimeResult<CodexRateLimitAccountsState>(
        'accounts.renameCodex',
        { accountId, displayName },
        ACCOUNT_MUTATION_TIMEOUT_MS
      ).catch((error: unknown) => {
        throw renameUnsupportedOnOldHost(error, null)
      }),
    // Why: a WSL lane needs the targeted RPC, or a null selection would clear the host lane.
    select: ({ accountId, runtime, wslDistro }) =>
      runtime === 'wsl' && accountId === null
        ? callRuntimeResult<CodexRateLimitAccountsState>(
            'accounts.selectCodexForTarget',
            { accountId, target: { runtime, wslDistro: requireWslAccountDistro(wslDistro) } },
            ACCOUNT_MUTATION_TIMEOUT_MS
          )
        : callRuntimeResult<CodexRateLimitAccountsState>(
            'accounts.selectCodex',
            { accountId },
            ACCOUNT_MUTATION_TIMEOUT_MS
          ),
    // PTY host owns launch-account records; return no stale panes instead of rejecting the sweep.
    listStalePanes: () => Promise.resolve([]),
    // No web-owned lane records; empty results let every pane use derivation.
    listRecordedPaneLanes: () => Promise.resolve({}),
    forgetStalePanes: () => Promise.resolve()
  }
}
