import { useSyncExternalStore } from 'react'
import { createListenerSubscription } from '../../../../../shared/events/listener-set'
import { createVoidListeners } from '../../../../../shared/events/void-listeners'
import {
  computeSnoozeUntilIso,
  pruneExpiredSnoozes
} from '../../../../../shared/agenda/agenda-grouping'
import type { AgendaSnoozePreset } from '../../../../../shared/agenda/agenda-types'

const STORAGE_KEY = 'mio.agenda.snoozed.v1'

const { listeners, notify } = createVoidListeners()
const subscribe = createListenerSubscription(listeners)

let cachedSnoozes: Record<string, string> | null = null

function readFromStorage(): Record<string, string> {
  if (typeof window === 'undefined') {
    return {}
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) {
      return {}
    }
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {}
    }
    const map: Record<string, string> = {}
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value === 'string') {
        map[key] = value
      }
    }
    return pruneExpiredSnoozes(map, Date.now())
  } catch {
    return {}
  }
}

function writeToStorage(next: Record<string, string>): void {
  cachedSnoozes = next
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
    } catch {
      // Ignore storage write errors in restricted environments.
    }
  }
  notify()
}

export function getSnoozedItemsSnapshot(): Record<string, string> {
  if (cachedSnoozes === null) {
    cachedSnoozes = readFromStorage()
  }
  return cachedSnoozes
}

export function useAgendaSnoozedMap(): Record<string, string> {
  return useSyncExternalStore(subscribe, getSnoozedItemsSnapshot, getSnoozedItemsSnapshot)
}

export function snoozeAgendaItem(
  itemId: string,
  preset: AgendaSnoozePreset,
  now = new Date()
): string {
  const untilIso = computeSnoozeUntilIso(preset, now)
  const pruned = pruneExpiredSnoozes(getSnoozedItemsSnapshot(), now.getTime())
  writeToStorage({ ...pruned, [itemId]: untilIso })
  return untilIso
}

export function unsnoozeAgendaItem(itemId: string): void {
  const current = getSnoozedItemsSnapshot()
  if (!(itemId in current)) {
    return
  }
  const next = { ...current }
  delete next[itemId]
  writeToStorage(next)
}
