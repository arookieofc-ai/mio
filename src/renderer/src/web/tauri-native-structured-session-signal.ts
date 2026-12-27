import type { RuntimeMobileSessionAgentTab } from '../../../shared/remote-runtime/session-graph/runtime-mobile-session-tab-contracts'
import type { RuntimeMobileSessionTabsResult } from '../../../shared/remote-runtime/session-graph/runtime-session-contracts'
import { isEndResult } from '../../../shared/remote-runtime/control/remote-runtime-shared-control-protocol'
import { createWebRuntimeApi } from './preload-api/runtime/web-runtime-api'
import { callRuntimeResult } from './runtime/client/web-runtime-calls'
import { webRuntimeState } from './runtime/client/web-runtime-session'

let structuredSessionHeld: boolean | undefined
let structuredSessionSubscription: { unsubscribe: () => void } | null = null
let structuredSessionSubscriptionStart: Promise<void> | null = null
let structuredSessionRetryTimer: ReturnType<typeof setTimeout> | null = null
const structuredSessionHeldListeners = new Set<(held: boolean) => void>()

function isSessionTabsResult(
  value: unknown
): value is { snapshots?: RuntimeMobileSessionTabsResult[] } {
  if (typeof value !== 'object' || value === null) {
    return false
  }
  if (!('snapshots' in value)) {
    return true
  }
  const snapshots = value.snapshots
  return (
    snapshots === undefined ||
    (Array.isArray(snapshots) &&
      snapshots.every(
        (snapshot) =>
          typeof snapshot === 'object' &&
          snapshot !== null &&
          'tabs' in snapshot &&
          Array.isArray(snapshot.tabs)
      ))
  )
}

function isAgentSessionTab(tab: unknown): tab is RuntimeMobileSessionAgentTab {
  return typeof tab === 'object' && tab !== null && 'type' in tab && tab.type === 'agent-session'
}

let heldRead:
  | {
      client: typeof webRuntimeState.activeClient
      environment: typeof webRuntimeState.activeEnvironment
      result: Promise<boolean>
    }
  | undefined

function holdsStructuredAgentSessions(): Promise<boolean> {
  const { activeClient: client, activeEnvironment: environment } = webRuntimeState
  if (!client || !environment) {
    return readStructuredAgentSessions()
  }
  if (heldRead?.client === client && heldRead.environment === environment) {
    return heldRead.result
  }
  const result = readStructuredAgentSessions()
  heldRead = { client, environment, result }
  queueMicrotask(() => {
    if (heldRead?.result === result) {
      heldRead = undefined
    }
  })
  return result
}

async function readStructuredAgentSessions(): Promise<boolean> {
  try {
    const result = await callRuntimeResult<unknown>('session.tabs.listAll')
    if (!isSessionTabsResult(result)) {
      return false
    }
    return (result.snapshots ?? []).some((snapshot) => snapshot.tabs.some(isAgentSessionTab))
  } catch {
    return false
  }
}

async function refreshStructuredAgentSessionSignal(): Promise<void> {
  const next = await holdsStructuredAgentSessions()
  const changed = structuredSessionHeld !== undefined && structuredSessionHeld !== next
  structuredSessionHeld = next
  if (changed) {
    for (const listener of structuredSessionHeldListeners) {
      listener(next)
    }
  }
}

function stopStructuredAgentSessionSubscription(): void {
  if (structuredSessionRetryTimer !== null) {
    clearTimeout(structuredSessionRetryTimer)
    structuredSessionRetryTimer = null
  }
  structuredSessionSubscription?.unsubscribe()
  structuredSessionSubscription = null
  structuredSessionSubscriptionStart = null
}

function scheduleStructuredAgentSessionSubscription(): void {
  if (structuredSessionHeldListeners.size === 0 || structuredSessionRetryTimer !== null) {
    return
  }
  structuredSessionRetryTimer = setTimeout(() => {
    structuredSessionRetryTimer = null
    void startStructuredAgentSessionSubscription()
  }, 500)
}

async function startStructuredAgentSessionSubscription(): Promise<void> {
  if (
    structuredSessionHeldListeners.size === 0 ||
    structuredSessionSubscription ||
    structuredSessionSubscriptionStart
  ) {
    return structuredSessionSubscriptionStart ?? Promise.resolve()
  }
  const start = (async () => {
    try {
      let activeSubscription: { unsubscribe: () => void } | null = null
      let ended = false
      const subscription = await createWebRuntimeApi().subscribe(
        { method: 'session.tabs.subscribeAll', params: { scope: 'agent-sessions' } },
        (response) => {
          if (!response.ok || isEndResult(response.result)) {
            ended = true
            if (activeSubscription && structuredSessionSubscription === activeSubscription) {
              structuredSessionSubscription = null
              scheduleStructuredAgentSessionSubscription()
            }
            return
          }
          heldRead = undefined
          void refreshStructuredAgentSessionSignal().catch(() => {})
        }
      )
      activeSubscription = subscription
      if (structuredSessionHeldListeners.size === 0 || ended) {
        subscription.unsubscribe()
        if (ended) {
          scheduleStructuredAgentSessionSubscription()
        }
      } else {
        structuredSessionSubscription = subscription
      }
    } catch {
      scheduleStructuredAgentSessionSubscription()
    }
  })()
  structuredSessionSubscriptionStart = start
  try {
    await start
  } finally {
    structuredSessionSubscriptionStart = null
  }
}

export function onStructuredAgentSessionsHeldChanged(
  callback: (held: boolean) => void
): () => void {
  structuredSessionHeldListeners.add(callback)
  void refreshStructuredAgentSessionSignal().catch(() => {})
  void startStructuredAgentSessionSubscription()
  return () => {
    structuredSessionHeldListeners.delete(callback)
    if (structuredSessionHeldListeners.size === 0) {
      stopStructuredAgentSessionSubscription()
    }
  }
}

export { holdsStructuredAgentSessions }
