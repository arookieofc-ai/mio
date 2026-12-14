import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'
import type {
  MagpieAccountsResponse,
  MagpieSubscriptionAccount
} from '../../../../shared/magpie/magpie-types'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { getMagpieAvailabilityTargetKey } from './magpie-availability'
import { setMagpieCachedValue } from './magpie-query-cache'
import {
  formatMagpieAgentDisplayName,
  parseMagpieAccountDisplay
} from '@/components/status-bar/accounts/magpie-account-menu-format'
import { parseMagpieResetAtMs } from '@/components/status-bar/accounts/magpie-account-usage-sync'
import {
  getExhaustedMagpiePools,
  isMagpieAccountQuotaExhausted,
  magpieAccountIdentityKey,
  selectMagpieFailoverCandidate
} from './magpie-failover-pools'

export {
  getExhaustedMagpiePools,
  isMagpieAccountQuotaExhausted,
  magpieAccountIdentityKey,
  selectMagpieFailoverCandidate
}

const AUTO_FAILOVER_STORAGE_KEY = 'mio:magpie-auto-failover-enabled'
const AGENT_FAILOVER_COOLDOWN_MS = 60_000
const ACCOUNT_RETRY_COOLDOWN_MS = 10 * 60_000

const autoFailoverListeners = new Set<() => void>()
const inFlightSwitches = new Map<string, Promise<MagpieAutoFailoverResult>>()
const lastAgentSwitchAt = new Map<string, number>()
const failedOutAccountUntil = new Map<string, number>()

function readAutoFailoverStorage(): boolean {
  try {
    if (typeof window === 'undefined') {
      return true
    }
    const raw = window.localStorage.getItem(AUTO_FAILOVER_STORAGE_KEY)
    return raw === null ? true : raw !== 'false'
  } catch {
    return true
  }
}

export function isMagpieAutoFailoverEnabled(): boolean {
  return readAutoFailoverStorage()
}

export function setMagpieAutoFailoverEnabled(enabled: boolean): void {
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(AUTO_FAILOVER_STORAGE_KEY, enabled ? 'true' : 'false')
    }
  } catch {
    // Ignore storage quota or private mode restrictions.
  }
  for (const listener of autoFailoverListeners) {
    listener()
  }
}

export function useMagpieAutoFailoverEnabled(): [boolean, (enabled: boolean) => void] {
  const [enabled, setEnabled] = useState<boolean>(() => isMagpieAutoFailoverEnabled())
  useEffect(() => {
    const sync = (): void => setEnabled(isMagpieAutoFailoverEnabled())
    autoFailoverListeners.add(sync)
    return () => {
      autoFailoverListeners.delete(sync)
    }
  }, [])
  return [enabled, setMagpieAutoFailoverEnabled]
}

function getSuppressedAccountKeys(targetKey: string, now: number): Set<string> {
  const prefix = `${targetKey}\0`
  const suppressed = new Set<string>()
  for (const [compoundKey, until] of failedOutAccountUntil.entries()) {
    if (until <= now) {
      failedOutAccountUntil.delete(compoundKey)
      continue
    }
    if (compoundKey.startsWith(prefix)) {
      suppressed.add(compoundKey.slice(prefix.length))
    }
  }
  return suppressed
}

function computeExhaustedCooldownUntil(account: MagpieSubscriptionAccount, now: number): number {
  const resets = account.windows
    .map((window) => parseMagpieResetAtMs(window.resetsAt))
    .filter((ms): ms is number => ms !== null && ms > now)
  if (resets.length > 0) {
    return Math.min(Math.min(...resets), now + 60 * 60_000)
  }
  return now + ACCOUNT_RETRY_COOLDOWN_MS
}

export type MagpieAutoFailoverResult =
  | { switched: false }
  | {
      switched: true
      agent: string
      fromLabel: string
      toLabel: string
      accounts: MagpieSubscriptionAccount[]
    }

/**
 * Concurrency-safe seamless Magpie account failover. Guards against duplicate triggers and
 * ping-pong loops with per-agent cooldowns and exhausted-source suppression.
 */
export async function tryMagpieAutoFailover(args: {
  target: RuntimeClientTarget
  agent: string
  accounts: readonly MagpieSubscriptionAccount[]
  forceActiveExhausted?: boolean
  chatContinuing?: boolean
  onSwitched?: (accounts: MagpieSubscriptionAccount[]) => void
  now?: number
}): Promise<MagpieAutoFailoverResult> {
  if (!isMagpieAutoFailoverEnabled()) {
    return { switched: false }
  }
  const now = args.now ?? Date.now()
  const targetKey = getMagpieAvailabilityTargetKey(args.target)
  const agentKey = `${targetKey}\0${args.agent.trim().toLowerCase()}`
  const existingInFlight = inFlightSwitches.get(agentKey)
  if (existingInFlight) {
    return existingInFlight
  }
  const lastAt = lastAgentSwitchAt.get(agentKey) ?? 0
  if (!args.forceActiveExhausted && now - lastAt < AGENT_FAILOVER_COOLDOWN_MS) {
    return { switched: false }
  }
  const excludedAccountKeys = getSuppressedAccountKeys(targetKey, now)
  const selection = selectMagpieFailoverCandidate({
    accounts: args.accounts,
    agent: args.agent,
    now,
    forceActiveExhausted: args.forceActiveExhausted,
    excludedAccountKeys
  })
  if (!selection) {
    return { switched: false }
  }

  const fromDisplay = parseMagpieAccountDisplay(selection.active)
  const toDisplay = parseMagpieAccountDisplay(selection.candidate)
  const run = (async (): Promise<MagpieAutoFailoverResult> => {
    try {
      const response = await callRuntimeRpc<MagpieAccountsResponse>(
        args.target,
        'magpie.switchAccount',
        {
          agent: selection.candidate.agent,
          target: toDisplay.target
        }
      )
      lastAgentSwitchAt.set(agentKey, now)
      failedOutAccountUntil.set(
        `${targetKey}\0${magpieAccountIdentityKey(selection.active)}`,
        computeExhaustedCooldownUntil(selection.active, now)
      )
      setMagpieCachedValue(args.target, 'accounts', response.accounts)
      args.onSwitched?.(response.accounts)

      const providerName = formatMagpieAgentDisplayName(selection.candidate.agent)
      toast.info(
        args.chatContinuing
          ? translate(
              'settings.magpie.accounts.autoSwitchedContinue',
              '{{agent}} quota exhausted — switched to {{account}} and continuing',
              { agent: providerName, account: toDisplay.label }
            )
          : translate(
              'settings.magpie.accounts.autoSwitched',
              '{{agent}} quota exhausted — switched to {{account}}',
              { agent: providerName, account: toDisplay.label }
            )
      )

      return {
        switched: true,
        agent: selection.candidate.agent,
        fromLabel: fromDisplay.label,
        toLabel: toDisplay.label,
        accounts: response.accounts
      }
    } catch (error) {
      console.warn(`Magpie auto-failover failed for ${args.agent}:`, error)
      lastAgentSwitchAt.set(agentKey, now)
      return { switched: false }
    } finally {
      inFlightSwitches.delete(agentKey)
    }
  })()
  inFlightSwitches.set(agentKey, run)
  return run
}

export function resetMagpieAutoFailoverStateForTests(): void {
  inFlightSwitches.clear()
  lastAgentSwitchAt.clear()
  failedOutAccountUntil.clear()
}
