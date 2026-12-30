import { useEffect, useReducer, useState } from 'react'
import { toast } from 'sonner'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import { translate } from '@/i18n/i18n'
import {
  emptyClaudeAccountsState,
  emptyCodexAccountsState,
  getProviderAccountsOwnerKey,
  watchProviderAccounts
} from '@/runtime/provider-accounts/observations/runtime-provider-accounts-client'
import type { RateLimitState } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { OrderedAccountProvider } from '../../../../../shared/agent-accounts/provider-account-order'
import type { DataRoster } from './account-services'

const REMOTE_ROSTER_RETRY_DELAY_MS = 5_000

type AccountRosterStatus = 'loading' | 'ready' | 'unavailable'
type AccountRosterState = { environmentId: string | null; status: AccountRosterStatus }

export function useAccountsPaneRoster(environmentId: string | null) {
  const remoteRoster = Boolean(environmentId) || isWebClientLocation()
  const [ownerCodexAccounts, setCodexAccounts] = useState(emptyCodexAccountsState)
  const [codexAccountsLoaded, setCodexAccountsLoaded] = useState(false)
  const [ownerClaudeAccounts, setClaudeAccounts] = useState(emptyClaudeAccountsState)
  const [ownerProfiles, setOwnerProfiles] = useState<DataRoster>()
  const [rosterOwner, setRosterOwner] = useState<Partial<Record<OrderedAccountProvider, string>>>(
    {}
  )
  const [ownerUsage, setOwnerUsage] = useState<{
    environmentId: string
    rateLimits: RateLimitState | null
  } | null>(null)
  const [accountRosterState, setAccountRosterState] = useState<AccountRosterState>(() => ({
    environmentId,
    status: remoteRoster ? 'loading' : 'ready'
  }))
  const [revision, reload] = useReducer((count: number) => count + 1, 0)
  useEffect(() => {
    const owner: RuntimeClientTarget = environmentId
      ? { kind: 'environment', environmentId }
      : { kind: 'local' }
    const ownerKey = getProviderAccountsOwnerKey(owner)
    // Web clients use the active server's stream even when the owner is addressed as local.
    const subscriptionTarget: RuntimeClientTarget = remoteRoster
      ? { kind: 'environment', environmentId: environmentId ?? 'active' }
      : owner
    let disposed = false
    let connectionId = 0
    let outageReported = false
    let watcher: ReturnType<typeof watchProviderAccounts> | null = null
    let retryTimer: ReturnType<typeof setTimeout> | null = null

    function reportLoadFailure(error?: unknown): void {
      if (outageReported) {
        return
      }
      outageReported = true
      toast.error(
        translate(
          'auto.components.settings.AccountsPane.loadAccountsFailed',
          'Could not load provider accounts.'
        ),
        error
          ? { description: String((error as Error)?.message ?? error) }
          : {
              description: translate(
                'auto.lib.dropFailureReason.hostUnreachable',
                'The connection to the host changed or dropped. Try again.'
              )
            }
      )
    }

    function closeAndRetry(): void {
      if (disposed) {
        return
      }
      connectionId += 1
      watcher?.close()
      watcher = null
      if (!retryTimer) {
        retryTimer = setTimeout(() => {
          retryTimer = null
          connect()
        }, REMOTE_ROSTER_RETRY_DELAY_MS)
      }
    }

    function loseConnection(error?: unknown): void {
      if (disposed) {
        return
      }
      setAccountRosterState({ environmentId, status: 'unavailable' })
      setOwnerUsage(null)
      setRosterOwner({})
      reportLoadFailure(error)
      closeAndRetry()
    }

    function connect(): void {
      if (disposed) {
        return
      }
      connectionId += 1
      const connection = connectionId
      const nextWatcher = watchProviderAccounts(subscriptionTarget, {
        onSnapshot: (snapshot) => {
          if (disposed || connection !== connectionId) {
            return
          }
          const failedProviders = snapshot.failedProviders ?? []
          if (
            remoteRoster &&
            (snapshot.opencode || snapshot.devin || snapshot.copilot || snapshot.grok)
          ) {
            setOwnerProfiles({
              opencode: snapshot.opencode,
              devin: snapshot.devin,
              copilot: snapshot.copilot,
              grok: snapshot.grok
            })
          }
          const codexLoaded = !failedProviders.includes('codex')
          const claudeLoaded = !failedProviders.includes('claude')
          if (codexLoaded) {
            setCodexAccounts(snapshot.codex)
            setCodexAccountsLoaded(true)
          }
          if (claudeLoaded) {
            setClaudeAccounts(snapshot.claude)
          }
          if (remoteRoster && (!codexLoaded || !claudeLoaded)) {
            loseConnection()
            return
          }
          outageReported = false
          setRosterOwner((current) => {
            const claude = claudeLoaded ? ownerKey : current.claude
            const codex = codexLoaded ? ownerKey : current.codex
            return current.claude === claude && current.codex === codex
              ? current
              : { claude, codex }
          })
          if (environmentId) {
            setOwnerUsage({ environmentId, rateLimits: snapshot.rateLimits })
          }
          if (remoteRoster) {
            setAccountRosterState({ environmentId, status: 'ready' })
          }
        },
        onClosedAfterSnapshot: () => {
          if (remoteRoster && !disposed && connection === connectionId) {
            loseConnection()
          }
        },
        onError: (error) => {
          if (disposed || connection !== connectionId) {
            return
          }
          if (remoteRoster) {
            loseConnection(error)
            return
          }
          reportLoadFailure(error)
        }
      })
      if (disposed || connection !== connectionId) {
        nextWatcher.close()
      } else {
        watcher = nextWatcher
      }
    }

    connect()
    return () => {
      disposed = true
      connectionId += 1
      if (retryTimer) {
        clearTimeout(retryTimer)
      }
      watcher?.close()
    }
  }, [environmentId, revision, remoteRoster])
  return {
    ownerCodexAccounts,
    setCodexAccounts,
    codexAccountsLoaded,
    setCodexAccountsLoaded,
    ownerClaudeAccounts,
    ownerProfiles,
    setClaudeAccounts,
    ownerUsage,
    rosterOwner,
    accountRosterStatus:
      accountRosterState.environmentId === environmentId
        ? accountRosterState.status
        : remoteRoster
          ? 'loading'
          : 'ready',
    reload
  }
}
