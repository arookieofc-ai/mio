import { useEffect, useState } from 'react'
import type { MagpieSubscriptionAccount } from '../../../../../shared/magpie/magpie-types'
import {
  getMagpieWindowUsedPercent,
  type MagpieAgentAccountGroup
} from './magpie-account-menu-format'
import { parseMagpieResetAtMs } from './magpie-account-usage-sync'

export type MagpieAccountSortMode = 'default' | 'remaining-desc' | 'reset-asc' | 'active-first'
export type MagpieRosterSortMode =
  | 'default'
  | 'remaining-desc'
  | 'used-desc'
  | 'reset-asc'
  | 'name-asc'
  | 'manual'

export const MAGPIE_ACCOUNT_SORT_ORDER: readonly MagpieAccountSortMode[] = [
  'default',
  'remaining-desc',
  'reset-asc',
  'active-first'
]

export const MAGPIE_ROSTER_SORT_ORDER: readonly MagpieRosterSortMode[] = [
  'default',
  'used-desc',
  'remaining-desc',
  'reset-asc',
  'name-asc',
  'manual'
]

const ACCOUNT_SORT_STORAGE_KEY = 'mio:magpie-account-sort-mode'
const ROSTER_SORT_STORAGE_KEY = 'mio:magpie-roster-sort-mode'
const ROSTER_MANUAL_ORDER_STORAGE_KEY = 'mio:magpie-roster-manual-order'

const accountSortListeners = new Set<() => void>()
const rosterSortListeners = new Set<() => void>()

function readStorage(key: string): string | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage.getItem(key) : null
  } catch {
    return null
  }
}

function writeStorage(key: string, value: string): void {
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(key, value)
    }
  } catch {
    // Ignore storage quota or private mode restrictions.
  }
}

export function getMagpieAccountSortMode(): MagpieAccountSortMode {
  const raw = readStorage(ACCOUNT_SORT_STORAGE_KEY)
  return MAGPIE_ACCOUNT_SORT_ORDER.find((candidate) => candidate === raw) ?? 'default'
}

export function setMagpieAccountSortMode(mode: MagpieAccountSortMode): void {
  writeStorage(ACCOUNT_SORT_STORAGE_KEY, mode)
  for (const listener of accountSortListeners) {
    listener()
  }
}

export function cycleMagpieAccountSortMode(current: MagpieAccountSortMode): MagpieAccountSortMode {
  const index = MAGPIE_ACCOUNT_SORT_ORDER.indexOf(current)
  return MAGPIE_ACCOUNT_SORT_ORDER[(index + 1) % MAGPIE_ACCOUNT_SORT_ORDER.length] ?? 'default'
}

export function useMagpieAccountSortMode(): [
  MagpieAccountSortMode,
  (mode: MagpieAccountSortMode) => void
] {
  const [mode, setMode] = useState<MagpieAccountSortMode>(() => getMagpieAccountSortMode())
  useEffect(() => {
    const sync = (): void => setMode(getMagpieAccountSortMode())
    accountSortListeners.add(sync)
    return () => {
      accountSortListeners.delete(sync)
    }
  }, [])
  return [mode, setMagpieAccountSortMode]
}

export function getMagpieRosterSortMode(): MagpieRosterSortMode {
  const raw = readStorage(ROSTER_SORT_STORAGE_KEY)
  return MAGPIE_ROSTER_SORT_ORDER.find((candidate) => candidate === raw) ?? 'default'
}

export function getMagpieRosterManualOrder(): string[] {
  const raw = readStorage(ROSTER_MANUAL_ORDER_STORAGE_KEY)
  if (!raw) {
    return []
  }
  try {
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed)
      ? parsed.filter((entry): entry is string => typeof entry === 'string' && entry.length > 0)
      : []
  } catch {
    return []
  }
}

export function setMagpieRosterSortMode(mode: MagpieRosterSortMode): void {
  writeStorage(ROSTER_SORT_STORAGE_KEY, mode)
  for (const listener of rosterSortListeners) {
    listener()
  }
}

export function setMagpieRosterManualOrder(order: readonly string[]): void {
  writeStorage(ROSTER_MANUAL_ORDER_STORAGE_KEY, JSON.stringify(order))
  writeStorage(ROSTER_SORT_STORAGE_KEY, 'manual')
  for (const listener of rosterSortListeners) {
    listener()
  }
}

export function cycleMagpieRosterSortMode(
  current: MagpieRosterSortMode,
  hasManualOrder: boolean
): MagpieRosterSortMode {
  const modes = hasManualOrder
    ? MAGPIE_ROSTER_SORT_ORDER
    : MAGPIE_ROSTER_SORT_ORDER.filter((mode) => mode !== 'manual')
  const index = modes.indexOf(current)
  return modes[(index + 1) % modes.length] ?? 'default'
}

export function useMagpieRosterSort(): {
  mode: MagpieRosterSortMode
  manualOrder: string[]
  setMode: (mode: MagpieRosterSortMode) => void
  setManualOrder: (order: readonly string[]) => void
} {
  const [state, setState] = useState(() => ({
    mode: getMagpieRosterSortMode(),
    manualOrder: getMagpieRosterManualOrder()
  }))
  useEffect(() => {
    const sync = (): void =>
      setState({
        mode: getMagpieRosterSortMode(),
        manualOrder: getMagpieRosterManualOrder()
      })
    rosterSortListeners.add(sync)
    return () => {
      rosterSortListeners.delete(sync)
    }
  }, [])
  return {
    mode: state.mode,
    manualOrder: state.manualOrder,
    setMode: setMagpieRosterSortMode,
    setManualOrder: setMagpieRosterManualOrder
  }
}

function accountEffectiveRemainingScores(
  account: MagpieSubscriptionAccount,
  now: number
): { minRemaining: number; avgRemaining: number; hasMeasured: boolean } {
  const remainingValues: number[] = []
  for (const window of account.windows) {
    const used = getMagpieWindowUsedPercent(window)
    if (used === null) {
      continue
    }
    const resetMs = parseMagpieResetAtMs(window.resetsAt)
    // A window whose reset timestamp already passed is treated as refreshed (100% remaining).
    const effectiveRemaining =
      resetMs !== null && resetMs <= now ? 100 : Math.max(0, Math.min(100, 100 - used))
    remainingValues.push(effectiveRemaining)
  }
  if (remainingValues.length === 0) {
    return { minRemaining: -1, avgRemaining: -1, hasMeasured: false }
  }
  const minRemaining = Math.min(...remainingValues)
  const avgRemaining =
    remainingValues.reduce((sum, value) => sum + value, 0) / remainingValues.length
  return { minRemaining, avgRemaining, hasMeasured: true }
}

function accountSoonestResetMs(account: MagpieSubscriptionAccount, now: number): number {
  const resets = account.windows
    .map((window) => parseMagpieResetAtMs(window.resetsAt))
    .filter((ms): ms is number => ms !== null)
  if (resets.length === 0) {
    return Number.POSITIVE_INFINITY
  }
  const pending = resets.filter((ms) => ms > now)
  return pending.length > 0 ? Math.min(...pending) : Math.min(...resets)
}

function compareAccountsByHeadroom(
  a: MagpieSubscriptionAccount,
  b: MagpieSubscriptionAccount,
  now: number
): number {
  if (a.on !== b.on) {
    return a.on ? -1 : 1
  }
  const scoreA = accountEffectiveRemainingScores(a, now)
  const scoreB = accountEffectiveRemainingScores(b, now)
  if (scoreA.hasMeasured !== scoreB.hasMeasured) {
    return scoreA.hasMeasured ? -1 : 1
  }
  if (scoreB.minRemaining !== scoreA.minRemaining) {
    return scoreB.minRemaining - scoreA.minRemaining
  }
  if (scoreB.avgRemaining !== scoreA.avgRemaining) {
    return scoreB.avgRemaining - scoreA.avgRemaining
  }
  if (a.active !== b.active) {
    return a.active ? -1 : 1
  }
  return 0
}

export function sortMagpieAccounts(
  accounts: readonly MagpieSubscriptionAccount[],
  mode: MagpieAccountSortMode,
  now = Date.now()
): MagpieSubscriptionAccount[] {
  if (mode === 'default' || accounts.length <= 1) {
    return [...accounts]
  }
  const indexed = accounts.map((account, index) => ({ account, index }))
  indexed.sort((left, right) => {
    let cmp = 0
    if (mode === 'remaining-desc') {
      cmp = compareAccountsByHeadroom(left.account, right.account, now)
    } else if (mode === 'reset-asc') {
      if (left.account.on !== right.account.on) {
        cmp = left.account.on ? -1 : 1
      } else {
        cmp =
          accountSoonestResetMs(left.account, now) - accountSoonestResetMs(right.account, now) ||
          compareAccountsByHeadroom(left.account, right.account, now)
      }
    } else if (mode === 'active-first') {
      if (left.account.active !== right.account.active) {
        cmp = left.account.active ? -1 : 1
      } else {
        cmp = compareAccountsByHeadroom(left.account, right.account, now)
      }
    }
    return cmp !== 0 ? cmp : left.index - right.index
  })
  return indexed.map((entry) => entry.account)
}

function groupPrimaryMaxUsed(group: MagpieAgentAccountGroup, now: number): number {
  const scores = accountEffectiveRemainingScores(group.activeAccount, now)
  return scores.hasMeasured ? 100 - scores.minRemaining : -1
}

export function sortMagpieAgentGroups(
  groups: readonly MagpieAgentAccountGroup[],
  mode: MagpieRosterSortMode,
  manualOrder: readonly string[] = [],
  now = Date.now()
): MagpieAgentAccountGroup[] {
  if (mode === 'default' || groups.length <= 1) {
    return [...groups]
  }
  const indexed = groups.map((group, index) => ({ group, index }))
  if (mode === 'manual') {
    const orderMap = new Map(
      manualOrder.map((agent, pos) => [agent.trim().toLowerCase(), pos] as const)
    )
    indexed.sort((a, b) => {
      const rankA = orderMap.get(a.group.agent.trim().toLowerCase()) ?? Number.POSITIVE_INFINITY
      const rankB = orderMap.get(b.group.agent.trim().toLowerCase()) ?? Number.POSITIVE_INFINITY
      return rankA - rankB || a.index - b.index
    })
    return indexed.map((entry) => entry.group)
  }
  indexed.sort((a, b) => {
    let cmp = 0
    if (mode === 'used-desc') {
      cmp = groupPrimaryMaxUsed(b.group, now) - groupPrimaryMaxUsed(a.group, now)
    } else if (mode === 'remaining-desc') {
      cmp = compareAccountsByHeadroom(a.group.activeAccount, b.group.activeAccount, now)
    } else if (mode === 'reset-asc') {
      cmp =
        accountSoonestResetMs(a.group.activeAccount, now) -
        accountSoonestResetMs(b.group.activeAccount, now)
    } else if (mode === 'name-asc') {
      cmp = a.group.displayName.localeCompare(b.group.displayName)
    }
    return cmp !== 0 ? cmp : a.index - b.index
  })
  return indexed.map((entry) => entry.group)
}

export function reorderMagpieAgentOrder(
  visibleAgents: readonly string[],
  fromAgent: string,
  toAgent: string
): string[] {
  const fromKey = fromAgent.trim().toLowerCase()
  const toKey = toAgent.trim().toLowerCase()
  if (fromKey === toKey) {
    return [...visibleAgents]
  }
  const normalized = visibleAgents.map((agent) => agent.trim().toLowerCase())
  const fromIndex = normalized.indexOf(fromKey)
  const toIndex = normalized.indexOf(toKey)
  if (fromIndex === -1 || toIndex === -1) {
    return [...visibleAgents]
  }
  const next = [...visibleAgents]
  const [moved] = next.splice(fromIndex, 1)
  next.splice(toIndex, 0, moved!)
  return next
}
