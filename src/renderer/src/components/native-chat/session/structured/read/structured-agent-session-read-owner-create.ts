import { createStructuredAgentSessionReadHydrate } from './structured-agent-session-read-hydrate'
import type { AgentProviderSessionMetadata } from '../../../../../../../shared/agent-session/lifecycle/agent-session-resume'
import { agentProviderSessionsEqual } from '../../../../../../../shared/agent-session/lifecycle/resume/agent-provider-session-equality'
import {
  EMPTY_STRUCTURED_AGENT_SESSION,
  reduceStructuredAgentSession,
  type StructuredAgentSessionAction
} from '../../../../../../../shared/agent-session/view/live-read/structured-agent-session-reducer'
import type { RuntimeClientTarget } from '../../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { startStructuredAgentSessionReadTransport } from './structured-agent-session-read-transport'
import { withDocumentSavesOnly } from './document-viewer-visibility'
import { createStructuredAgentSessionPRLinkObserver } from './structured-agent-session-pr-link-observer'
import { nativeChatShowsPromptSuggestions } from '../../../../../../../shared/native-chat/settings/native-chat-appearance-settings'
import { observeWorkerDockFeed } from '../../../tools/tasks/dock/warm-worker-dock-feed'

import { createStructuredAgentSessionReadActivity } from './structured-agent-session-read-activity'
import { createStructuredAgentSessionReadHistoryRetention } from './structured-agent-session-read-history-retention'
import { createStructuredAgentSessionOlderPageLoader } from './structured-agent-session-older-page-loader'
import type {
  StructuredAgentSessionReadSnapshot,
  StructuredAgentSessionReadOwner,
  StructuredAgentSessionReadEffects
} from './structured-agent-session-read-owner-contract'
import { NATIVE_CHAT_INITIAL_LIMIT } from '../../../viewport/history/native-chat-pagination'

import {
  adoptStructuredReadOwner,
  forgetStructuredReadOwner
} from './structured-agent-session-read-owner-registry'

export function createReadOwner(
  key: string,
  sessionId: string,
  target: RuntimeClientTarget | null
): StructuredAgentSessionReadOwner {
  let snapshot: StructuredAgentSessionReadSnapshot = {
    state: EMPTY_STRUCTURED_AGENT_SESSION,
    loadingOlder: false,
    olderHistoryGeneration: 0,
    initialHistoryAutoLoad: true,
    current: false
  }
  let stopActiveRun: (() => void) | null = null
  const retiredHistoryRead = (): boolean => true
  let captureActiveHistoryReadGuard = (): (() => boolean) => retiredHistoryRead
  const activations = new Map<symbol, StructuredAgentSessionReadEffects>()
  const listeners = new Set<() => void>()
  const commandListeners = new Set<() => void>()
  let disposed = false
  // Only a chat a transcript showed is worth keeping for a fast reopen; prompt and tool-step readers aren't.
  let shownAsTranscript = false
  const activity = createStructuredAgentSessionReadActivity(
    () => !disposed,
    () => snapshot.state,
    () => deleteIfUnused()
  )
  const observePRLinks = target
    ? createStructuredAgentSessionPRLinkObserver(sessionId, target)
    : () => {}

  const emit = (): void => {
    for (const listener of listeners) {
      listener()
    }
  }
  const setSnapshot = (next: StructuredAgentSessionReadSnapshot): void => {
    if (next === snapshot) {
      return
    }
    snapshot = next
    emit()
  }
  const apply = (action: StructuredAgentSessionAction): void => {
    const state = reduceStructuredAgentSession(snapshot.state, action, Date.now())
    if (
      state.submissions !== snapshot.state.submissions ||
      state.queuedMessages !== snapshot.state.queuedMessages
    ) {
      activity.observe(state)
    }
    // Published even when the frame changed nothing: a caught-up resume is an empty batch.
    const current =
      snapshot.current ||
      (action.type === 'event' &&
        action.event.type !== 'end' &&
        !(action.event.type === 'batch' && action.event.hasNewer))
    if (state !== snapshot.state || current !== snapshot.current) {
      setSnapshot({ ...snapshot, state, current })
    }
  }
  const markStale = (): void => {
    if (snapshot.current) {
      setSnapshot({ ...snapshot, current: false })
    }
  }
  const setProviderSession = (providerSession: AgentProviderSessionMetadata | undefined): void => {
    if (!agentProviderSessionsEqual(undefined, snapshot.providerSession, providerSession)) {
      setSnapshot({ ...snapshot, providerSession })
    }
  }
  const invalidateOlderPages = (): void => {
    setSnapshot({
      ...snapshot,
      loadingOlder: false,
      olderHistoryGeneration: snapshot.olderHistoryGeneration + 1
    })
  }
  const hydrate = createStructuredAgentSessionReadHydrate({
    target,
    sessionId,
    getState: () => snapshot.state,
    apply,
    setProviderSession
  })

  const start = (effects: StructuredAgentSessionReadEffects): void => {
    if (!target) {
      return
    }
    if (snapshot.state.epoch === null) {
      apply({ type: 'loading' })
    }
    const dock = observeWorkerDockFeed(
      target,
      sessionId,
      () => snapshot.state.backgroundTasks?.workerDock,
      replyText
    )
    const transport = startStructuredAgentSessionReadTransport({
      showsPromptSuggestions: nativeChatShowsPromptSuggestions(effects.getState().settings),
      replyText,
      subscribeRetryNow: effects.subscribeRetryNow,
      applyRequests: apply,
      applyEvent: (event, options) => {
        const lostCommands =
          snapshot.state.commands != null && 'commands' in event && event.commands === null
        apply({ type: 'event', event, ...options })
        if (
          event.type !== 'end' &&
          (event.commandsChanged || options?.opensSubscription || lostCommands)
        ) {
          commandListeners.forEach((listener) => listener())
        }
        observePRLinks(event, effects.getState)
        dock.update()
      },
      applyError: (message, refusal) => {
        // After loading, transport failures retain history while retrying; host refusals are explicit answers to show.
        if (snapshot.state.epoch !== null && refusal === undefined) {
          return
        }
        apply({ type: 'error', message, refusal })
      },
      getCursor: () => snapshot.state.cursor,
      onContactLost: markStale,
      onHistoryReadInvalidated: invalidateOlderPages,
      hydrate: snapshot.state.epoch === null ? hydrate : undefined,
      sessionId,
      target
    })
    captureActiveHistoryReadGuard = transport.captureHistoryReadGuard
    stopActiveRun = () => {
      captureActiveHistoryReadGuard = () => retiredHistoryRead
      dock.dispose()
      transport.dispose()
      stopActiveRun = null
      markStale()
    }
  }

  // Tool-step and prompt readers share the read but draw no reply text, so they take no live text.
  const replyTextListeners = new Set<() => void>()
  const replyTextRefreshListeners = new Set<() => void>()
  const watchSet = (set: Set<() => void>) => (fn: () => void) => {
    set.add(fn)
    return () => set.delete(fn)
  }
  const replyTextShown = (): boolean =>
    [...activations.values()].some((effects) => effects.showsReplyText === true)
  const replyText = withDocumentSavesOnly(sessionId, {
    shown: replyTextShown,
    subscribe: watchSet(replyTextListeners),
    subscribeRefresh: watchSet(replyTextRefreshListeners)
  })
  const noteReaders = (before: boolean): void => {
    if (replyTextShown() !== before) {
      replyTextListeners.forEach((changed) => changed())
    }
  }

  let owner: StructuredAgentSessionReadOwner
  let retained = 0
  const isUnused = (): boolean =>
    activations.size + listeners.size + commandListeners.size === 0 &&
    retained === 0 &&
    !activity.retained()
  const retention = createStructuredAgentSessionReadHistoryRetention({
    getSnapshot: () => snapshot,
    setSnapshot,
    observeSubmissions: activity.observe,
    isDisposed: () => disposed,
    isUnused
  })
  const deleteIfUnused = (): void => {
    if (isUnused()) {
      const keepWarm = !disposed && shownAsTranscript && snapshot.state.epoch !== null
      if (keepWarm) {
        // Kept without a reader: only the initial window, so each kept chat stays small.
        retention.trim(NATIVE_CHAT_INITIAL_LIMIT)
      }
      forgetStructuredReadOwner(key, owner, keepWarm)
    }
  }
  const subscribeTo = (collection: Set<() => void>, listener: () => void): (() => void) => {
    if (disposed) {
      return () => {}
    }
    adoptStructuredReadOwner(key, owner)
    collection.add(listener)
    return () => {
      collection.delete(listener)
      deleteIfUnused()
    }
  }
  owner = {
    retain: () => {
      adoptStructuredReadOwner(key, owner)
      retained++
      let released = false
      return () => {
        if (!released) {
          released = true
          retained--
          deleteIfUnused()
        }
      }
    },
    trackSend: activity.trackSend,
    admit: activity.admit,
    publishCreated: (page) => {
      if (snapshot.state.epoch === null) {
        apply({ type: 'history-page', page })
      }
    },
    activate: (effects) => {
      if (disposed) {
        return () => {}
      }
      // Remounts and StrictMode re-run setup on an owner whose cleanup just forgot it.
      adoptStructuredReadOwner(key, owner)
      const token = Symbol(sessionId)
      shownAsTranscript ||= effects.showsReplyText === true
      const before = replyTextShown()
      activations.set(token, effects)
      if (activations.size === 1) {
        start(effects)
      }
      noteReaders(before)
      if (activations.size > 1 && before && effects.showsReplyText === true && !disposed) {
        replyTextRefreshListeners.forEach((refresh) => refresh())
      }
      return () => {
        const wasShown = replyTextShown()
        activations.delete(token)
        noteReaders(wasShown)
        if (activations.size === 0) {
          stopActiveRun?.()
          deleteIfUnused()
        }
      }
    },
    resync: () => {
      const effects = activations.values().next().value
      if (!effects) {
        return
      }
      stopActiveRun?.()
      start(effects)
    },
    dispose: () => {
      disposed = true
      retention.forget()
      activity.dispose()
      activations.clear()
      listeners.clear()
      commandListeners.clear()
      replyTextListeners.clear()
      replyTextRefreshListeners.clear()
      stopActiveRun?.()
    },
    getSnapshot: () => snapshot,
    trimHistory: retention.trimAll,
    retainHistory: retention.retain,
    subscribeCommandsChanged: (listener) => subscribeTo(commandListeners, listener),
    loadOlder: createStructuredAgentSessionOlderPageLoader({
      target,
      sessionId,
      getSnapshot: () => snapshot,
      setSnapshot,
      apply,
      captureHistoryReadGuard: () => {
        const stopped = captureActiveHistoryReadGuard()
        const generation = snapshot.olderHistoryGeneration
        return () => stopped() || generation !== snapshot.olderHistoryGeneration
      }
    }),
    subscribe: (listener) => subscribeTo(listeners, listener)
  }
  return owner
}
