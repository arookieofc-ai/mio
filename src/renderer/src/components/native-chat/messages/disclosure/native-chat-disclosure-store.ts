// Keep disclosures outside windowed rows so scrolling cannot erase reader choices; standalone rows fall back to local state.

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  useSyncExternalStore
} from 'react'
import type { VirtualItem } from '@tanstack/react-virtual'
import {
  KEPT_TRANSCRIPTS_PER_TAB,
  useNativeChatViewSlot
} from '../../pane/ownership/native-chat-view-memory'

export type NativeChatDisclosureStore = {
  deferToolRunMount?: boolean
  read: (key: string) => boolean | undefined
  subscribe?: (key: string, listener: () => void) => () => void
  /** Opening with `group` (a key prefix) closes that group's other open keys: one open at a time. */
  write: (key: string, open: boolean, group?: string) => void
  toolRunMeasurements: Map<string, VirtualItem[]>
}

export const NativeChatDisclosureContext = createContext<NativeChatDisclosureStore | null>(null)

/** Bound disclosure memory across long-lived sessions. */
export const MAX_NATIVE_CHAT_DISCLOSURES = 512

const NO_DISCLOSURES: ReadonlyMap<string, boolean> = new Map()

type DisclosureSlot = ReturnType<typeof useNativeChatViewSlot<ReadonlyMap<string, boolean>>>

function createDisclosures(slot: DisclosureSlot) {
  const listeners = new Map<string, Set<() => void>>()
  let detach: (() => void) | undefined
  let snapshot = NO_DISCLOSURES
  const read = () => slot?.read() ?? snapshot

  function publish(next: ReadonlyMap<string, boolean>): void {
    const previous = snapshot
    if (previous === next) {
      return
    }
    snapshot = next
    for (const [key, value] of next) {
      if (previous.get(key) !== value) {
        listeners.get(key)?.forEach((notify) => notify())
      }
    }
    for (const key of previous.keys()) {
      if (!next.has(key)) {
        listeners.get(key)?.forEach((notify) => notify())
      }
    }
  }

  function subscribe(key: string, listener: () => void): () => void {
    if (slot && listeners.size === 0) {
      snapshot = slot.read()
      detach = slot.subscribe(() => publish(slot.read()))
    }
    const group = listeners.get(key) ?? new Set<() => void>()
    listeners.set(key, group)
    group.add(listener)
    return () => {
      group.delete(listener)
      if (group.size === 0) {
        listeners.delete(key)
      }
      if (listeners.size === 0) {
        detach?.()
        detach = undefined
      }
    }
  }

  function write(key: string, next: boolean, group?: string): void {
    const current = read()
    let updated: Map<string, boolean> | undefined
    if (next && group !== undefined) {
      for (const [other, open] of current) {
        if (open && other !== key && other.startsWith(group)) {
          updated ??= new Map(current)
          updated.set(other, false)
        }
      }
    }
    if (!updated && current.get(key) === next) {
      return
    }
    updated ??= new Map(current)
    updated.set(key, next)
    if (updated.size > MAX_NATIVE_CHAT_DISCLOSURES) {
      const oldest = updated.keys().next().value
      if (oldest !== undefined && oldest !== key) {
        updated.delete(oldest)
      }
    }
    if (slot) {
      slot.write(updated)
    } else {
      publish(updated)
    }
  }

  return { read: (key: string) => read().get(key), write, subscribe }
}

/** `memoryKey` names the transcript within its chat tab, so a released chat view returns with its disclosures. */
export function useNativeChatDisclosures(
  memoryKey?: string,
  deferToolRunMount = false
): NativeChatDisclosureStore {
  const slot = useNativeChatViewSlot(
    `disclosures:${memoryKey ?? ''}`,
    NO_DISCLOSURES,
    KEPT_TRANSCRIPTS_PER_TAB
  )
  const [local] = useState(() => createDisclosures(null))
  const [toolRunMeasurements] = useState(() => new Map<string, VirtualItem[]>())
  return useMemo(
    () => ({ ...(slot ? createDisclosures(slot) : local), toolRunMeasurements, deferToolRunMount }),
    [slot, local, toolRunMeasurements, deferToolRunMount]
  )
}

export type NativeChatDisclosure = {
  deferToolRunMount?: boolean
  open: boolean
  /** A reader's choice: remembered past this row's lifetime when keyed. */
  setOpen: (next: boolean) => void
}

export function useNativeChatDisclosure(
  key: string | undefined,
  initialOpen: boolean,
  /** A key prefix whose disclosures open one at a time. */
  group?: string
): NativeChatDisclosure {
  const store = useContext(NativeChatDisclosureContext)
  const [local, setLocal] = useState({ key, initialOpen, open: initialOpen })
  const write = store?.write
  const subscribe = useCallback(
    (listener: () => void) =>
      (key === undefined ? undefined : store?.subscribe?.(key, listener)) ?? (() => {}),
    [key, store]
  )
  const read = () => (key === undefined ? undefined : store?.read(key))
  const saved = useSyncExternalStore(subscribe, read, read)
  const localOpen =
    local.key === key && local.initialOpen === initialOpen ? local.open : initialOpen
  const open = saved ?? localOpen
  const setOpen = useCallback(
    (next: boolean) => {
      setLocal({ key, initialOpen, open: next })
      if (key !== undefined && write) {
        write(key, next, group)
      }
    },
    [group, initialOpen, key, write]
  )
  return { open, setOpen, deferToolRunMount: store?.deferToolRunMount }
}
