import {
  AGENT_HOOK_NOTIFICATION_METHOD,
  AGENT_HOOK_SHED_FIELDS_KEY,
  createShedSubagentsField,
  type AgentHookUnavailableEnvelope,
  type AgentHookRelayEnvelope
} from '../../../shared/agent-hook-listener/transport/agent-hook-relay'
import { setBoundedMapEntry } from '../../../shared/collections/bounded-collection'
import { fitInteractivePrompt } from '../../../shared/agent-status/contracts/agent-status-field-normalization'
import type { JsonRpcNotification } from '../../transport/wire/protocol'
import type { RelayDispatcher } from '../../transport/publication/dispatcher'

// Shed reconstructible fields first; keep state/paneKey and preserve interactivePrompt longest so waiting panes remain answerable.
// Mark shed rosters on the wire so clients restore cached subagents instead of permitting hibernation.
const SHED_ORDER = ['lastAssistantMessage', 'subagents', 'interactivePrompt'] as const

// Snapshots have no ack; briefly retry queue-full rejection so stale state need not wait for reattach replay.
const REDELIVERY_INTERVAL_MS = 250
const MAX_REDELIVERY_ATTEMPTS = 40
// Why: a wedged link must not pin snapshots for panes that are already gone; recency-evict the rest.
const MAX_PENDING_PANES = 64

type PendingEnvelope = {
  notification: JsonRpcNotification
  /** Zero means the timer budget is exhausted and one capacity-driven attempt remains. */
  attemptsLeft: number
}

type RedeliveryState = {
  pending: Map<string, PendingEnvelope>
  timer: ReturnType<typeof setInterval> | null
}

const redeliveryByDispatcher = new WeakMap<RelayDispatcher, RedeliveryState>()

function notificationFor(
  envelope: AgentHookRelayEnvelope | AgentHookUnavailableEnvelope,
  shedFields: readonly string[] = []
): JsonRpcNotification {
  const params =
    envelope.payload === null ? { ...envelope } : (envelope as unknown as Record<string, unknown>)
  return {
    jsonrpc: '2.0',
    method: AGENT_HOOK_NOTIFICATION_METHOD,
    params:
      shedFields.length === 0
        ? params
        : { ...params, [AGENT_HOOK_SHED_FIELDS_KEY]: [...shedFields] }
  }
}

function fitWaitingInteractivePrompt(
  dispatcher: RelayDispatcher,
  envelope: AgentHookRelayEnvelope,
  shedFields: readonly string[]
): AgentHookRelayEnvelope | null {
  const prompt = envelope.payload.interactivePrompt
  if (!prompt) {
    return null
  }
  const fitted = fitInteractivePrompt(prompt, (interactivePrompt) =>
    dispatcher.fitsNotification(
      notificationFor(
        { ...envelope, payload: { ...envelope.payload, interactivePrompt } },
        shedFields
      )
    )
  )
  return fitted === null
    ? null
    : { ...envelope, payload: { ...envelope.payload, interactivePrompt: fitted } }
}

export function publishAgentHookEnvelope(
  dispatcher: RelayDispatcher,
  envelope: AgentHookRelayEnvelope | AgentHookUnavailableEnvelope
): void {
  if (!dispatcher.connected) {
    return
  }
  let candidate = envelope
  const shedFields: string[] = []
  let step = 0
  for (;;) {
    const notification = notificationFor(candidate, shedFields)
    while (step < SHED_ORDER.length && candidate.payload?.[SHED_ORDER[step]] === undefined) {
      step += 1
    }
    // Suppress intermediate drops when a smaller snapshot can still be delivered.
    const result = dispatcher.publishNotification(notification, step >= SHED_ORDER.length)
    if (result === 'queue-full') {
      setPendingEnvelope(dispatcher, envelope.paneKey, notification)
      return
    }
    if (result === 'sent' || candidate.payload === null || step >= SHED_ORDER.length) {
      clearPendingEnvelope(dispatcher, envelope.paneKey)
      return
    }
    const field = SHED_ORDER[step]
    step += 1
    if (field === 'interactivePrompt' && candidate.payload.state === 'waiting') {
      const fitted = fitWaitingInteractivePrompt(dispatcher, candidate, shedFields)
      if (fitted) {
        candidate = fitted
        continue
      }
      // A waiting snapshot without an answerable card must not reach web/mobile.
      dispatcher.publishNotification(notification)
      clearPendingEnvelope(dispatcher, envelope.paneKey)
      return
    }
    // Copy before shedding: the server caches this envelope for reconnect replay.
    candidate = { ...candidate, payload: { ...candidate.payload } }
    const shedField =
      field === 'subagents' ? createShedSubagentsField(candidate.payload.subagents ?? []) : field
    delete candidate.payload[field]
    shedFields.push(shedField)
  }
}

function setPendingEnvelope(
  dispatcher: RelayDispatcher,
  paneKey: string,
  notification: JsonRpcNotification
): void {
  let state = redeliveryByDispatcher.get(dispatcher)
  if (!state) {
    state = { pending: new Map(), timer: null }
    redeliveryByDispatcher.set(dispatcher, state)
    // A disposed dispatcher can never accept the retry, and pending params pin the cached payload.
    dispatcher.onDisposed(() => stopRedelivery(dispatcher))
    dispatcher.onProducerCapacity(() => runFinalCapacityPass(dispatcher))
  }
  // Keep only the newest snapshot per pane; delete/set makes recency eviction follow Map order.
  setBoundedMapEntry(
    state.pending,
    paneKey,
    { notification, attemptsLeft: MAX_REDELIVERY_ATTEMPTS },
    MAX_PENDING_PANES
  )
  if (!state.timer) {
    const timer = setInterval(() => runRedeliveryPass(dispatcher), REDELIVERY_INTERVAL_MS)
    if (typeof timer.unref === 'function') {
      timer.unref()
    }
    state.timer = timer
  }
}

function clearPendingEnvelope(dispatcher: RelayDispatcher, paneKey: string): void {
  const state = redeliveryByDispatcher.get(dispatcher)
  if (!state?.pending.delete(paneKey) || state.pending.size > 0) {
    return
  }
  stopRedelivery(dispatcher)
}

function stopRedelivery(dispatcher: RelayDispatcher): void {
  const state = redeliveryByDispatcher.get(dispatcher)
  if (!state) {
    return
  }
  state.pending.clear()
  stopRedeliveryTimer(state)
}

function stopRedeliveryTimer(state: RedeliveryState): void {
  if (state.timer) {
    clearInterval(state.timer)
    state.timer = null
  }
}

function runRedeliveryPass(dispatcher: RelayDispatcher): void {
  const state = redeliveryByDispatcher.get(dispatcher)
  if (!state) {
    return
  }
  const connected = dispatcher.connected
  for (const [paneKey, pending] of Array.from(state.pending)) {
    if (pending.attemptsLeft <= 0) {
      continue
    }
    const sent = connected && dispatcher.publishNotification(pending.notification) === 'sent'
    pending.attemptsLeft -= 1
    if (!connected || sent) {
      state.pending.delete(paneKey)
    }
  }
  if (state.pending.size === 0) {
    stopRedelivery(dispatcher)
  } else if (Array.from(state.pending.values()).every((pending) => pending.attemptsLeft <= 0)) {
    stopRedeliveryTimer(state)
  }
}

function runFinalCapacityPass(dispatcher: RelayDispatcher): void {
  const state = redeliveryByDispatcher.get(dispatcher)
  if (!state) {
    return
  }
  const connected = dispatcher.connected
  for (const [paneKey, pending] of Array.from(state.pending)) {
    if (pending.attemptsLeft > 0) {
      continue
    }
    // Delete before publishing because a synchronous sink settlement emits capacity reentrantly.
    state.pending.delete(paneKey)
    if (connected) {
      dispatcher.publishNotification(pending.notification)
    }
  }
  if (state.pending.size === 0) {
    stopRedelivery(dispatcher)
  }
}
