// Share one read-only host status stream per target. Retain latest summaries across disconnect and merge fresh snapshots; tab maps own visibility, so this feed retracts only deleted chats' summaries.

import { AGENT_SESSION_WORKSPACE_SLEEP_MARK_RUNTIME_CAPABILITY } from '../../../../../shared/agent-session/lifecycle/stopping/agent-session-workspace-sleep'
import type {
  AgentSessionStatusEvent,
  AgentSessionStatusSummary
} from '../../../../../shared/agent-session/agent-session-wire'
import {
  foldAgentSessionConversationNames,
  type AgentSessionConversationNames
} from '../../../../../shared/agent-session/conversation-naming/agent-session-conversation-names'
import {
  AgentSessionAssociationObservation,
  applyAgentSessionStatusEvent,
  revokeAgentSessionStatusLiveInPlace,
  type AgentSessionStatusSnapshot
} from '../../../../../shared/agent-session/view/agent-session-status-snapshot-fold'
import { AGENT_SESSION_STATUS_FEED_RUNTIME_CAPABILITY } from '../../../../../shared/agent-session/view/agent-session-attention-capabilities'
import { agentSessionStatusSleptAt } from '../../../../../shared/agent-session/view/agent-session-status-slept-at'
import { runtimeEnvironmentSupportsCapability } from '../../rpc/compatibility/runtime-capability-proof'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { subscribeStructuredAgentSessionStatus } from '../requests/structured-agent-session-subscriptions'
import { createStructuredAgentSessionFeedConnection } from './structured-agent-session-feed-connection'
import {
  createStructuredAgentSessionStatusDispatch,
  membershipChanges,
  type StructuredAgentSessionStatusChange
} from './structured-agent-session-status-dispatch'

export type StructuredAgentSessionStatusFeedOwner = {
  activate: () => () => void
  /** The live map, updated in place: read entries, never use its identity as a change signal. */
  getSnapshot: () => AgentSessionStatusSnapshot
  getNamingSnapshot: () => AgentSessionConversationNames
  getAssociationRevision: () => number
  getSessionSleepState: (sessionId: string) => number | null | undefined
  getNamingActive: (sessionId: string) => boolean | null
  getSessionObservation: (sessionId: string) => 'live' | 'unverifiable'
  /** Host-wide readers; each update says which sessions it touched. */
  subscribe: (listener: (change: StructuredAgentSessionStatusChange) => void) => () => void
  /** Per-chat readers wake only for updates touching their session. */
  subscribeSession: (sessionId: string, listener: () => void) => () => void
}

/** `stop` is the map's own teardown, not part of the owner contract callers hold. */
type OwnedStatusFeed = StructuredAgentSessionStatusFeedOwner & { stop: () => void }

const owners = new Map<string, OwnedStatusFeed>()

export function structuredAgentSessionStatusFeedKey(target: RuntimeClientTarget): string {
  return target.kind === 'local' ? 'local' : `environment:${target.environmentId}`
}

function createOwner(target: RuntimeClientTarget): OwnedStatusFeed {
  // Updated in place like a keyed entity store: one session's change must not copy every retained summary.
  const snapshot = new Map<string, AgentSessionStatusSummary>()
  let names: AgentSessionConversationNames = new Map()
  const associations = new AgentSessionAssociationObservation()
  let namingActiveSessionIds: Set<string> | null = null
  const confirmedSessions = new Set<string>()
  // Disconnect revokes live execution, but each chat's last Sleep answer still holds.
  const knownSleep = new Map<string, number | null>()
  const dispatch = createStructuredAgentSessionStatusDispatch()
  const emit = dispatch.emit
  const activations = new Set<symbol>()
  let sleepResolved = false

  const applyEvent = (event: AgentSessionStatusEvent): void => {
    const touched = new Set<string>()
    let wholeHost = false
    if (event.type === 'snapshot') {
      // Naming metadata precedes the full status snapshot and says nothing about Sleep.
      const resolvesSleep = !sleepResolved && event.namingActiveSessionIds === undefined
      sleepResolved ||= resolvesSleep
      // Resolving Sleep or first learning naming activity answers for every session, listed or not.
      wholeHost = resolvesSleep
      connection.resetBackoff()
      if (event.namingActiveSessionIds !== undefined) {
        const next = new Set(event.namingActiveSessionIds)
        const moved = membershipChanges(namingActiveSessionIds, next)
        wholeHost ||= moved === null
        moved?.forEach((sessionId) => touched.add(sessionId))
        namingActiveSessionIds = next
      }
      // Paired-host frames are unchecked; the names fold ignores a malformed list, so must this.
      for (const note of Array.isArray(event.conversationNames) ? event.conversationNames : []) {
        if (typeof note?.sessionId === 'string') {
          touched.add(note.sessionId)
        }
      }
      for (const session of event.sessions) {
        confirmedSessions.add(session.sessionId)
        knownSleep.set(session.sessionId, agentSessionStatusSleptAt(session))
      }
    } else if (event.type === 'status') {
      confirmedSessions.add(event.session.sessionId)
      knownSleep.set(event.session.sessionId, agentSessionStatusSleptAt(event.session))
    } else if (event.type === 'removed' && Array.isArray(event.sessionIds)) {
      for (const sessionId of event.sessionIds) {
        confirmedSessions.delete(sessionId)
        knownSleep.delete(sessionId)
      }
    } else {
      return
    }
    associations.observe(event)
    // Names stay copy-on-write: tab-name observation compares this map's identity, and it copies only on a rename.
    names = foldAgentSessionConversationNames(names, event)
    for (const sessionId of applyAgentSessionStatusEvent(snapshot, event)) {
      touched.add(sessionId)
    }
    emit(wholeHost ? null : touched)
  }
  const connection = createStructuredAgentSessionFeedConnection(target, {
    isLive: () => activations.size > 0,
    open,
    subscribe: subscribeStructuredAgentSessionStatus,
    onOpening: () => associations.renew(),
    onEvent: applyEvent,
    onLost: () => {
      // Lost contact revokes verified execution, never proves exit or settles sessions.
      namingActiveSessionIds = null
      confirmedSessions.clear()
      revokeAgentSessionStatusLiveInPlace(snapshot)
      emit(null)
    }
  })
  function open(): void {
    const candidate = connection.begin()
    if (target.kind !== 'environment') {
      // A local host is this build; only a remote one can predate the method.
      connection.subscribe(candidate)
      return
    }
    const environmentId = target.environmentId
    void Promise.all([
      runtimeEnvironmentSupportsCapability(
        environmentId,
        AGENT_SESSION_STATUS_FEED_RUNTIME_CAPABILITY
      ),
      runtimeEnvironmentSupportsCapability(
        environmentId,
        AGENT_SESSION_WORKSPACE_SLEEP_MARK_RUNTIME_CAPABILITY
      )
    ])
      .then(([supported, marksSleep]) => {
        if (!connection.active(candidate)) {
          return
        }
        if (!marksSleep || !supported) {
          sleepResolved = true
          emit(null)
        }
        // Unsupported method is final to avoid endless relay probes; failed capability probes remain retryable.
        if (supported) {
          connection.subscribe(candidate)
          return
        }
        console.warn('[structured-session-status] host too old for the status feed', environmentId)
      })
      .catch(() => connection.lose(candidate))
  }
  const stop = (): void => {
    connection.stop()
    // Teardown has no active readers; next subscription owns re-confirmation.
    const observed = confirmedSessions.size > 0 || namingActiveSessionIds !== null
    namingActiveSessionIds = null
    confirmedSessions.clear()
    // Readers that outlive activation (hooks that activate conditionally) must see lost observation too.
    if (revokeAgentSessionStatusLiveInPlace(snapshot).length > 0 || observed) {
      emit(null)
    }
  }

  return {
    activate: () => {
      const token = Symbol('status-feed')
      activations.add(token)
      if (activations.size === 1) {
        open()
      }
      return () => {
        activations.delete(token)
        if (activations.size === 0) {
          stop()
        }
      }
    },
    getSnapshot: () => snapshot,
    getNamingSnapshot: () => names,
    getAssociationRevision: () => associations.revision,
    getSessionSleepState: (sessionId) => {
      const known = knownSleep.get(sessionId)
      return known !== undefined ? known : sleepResolved ? null : undefined
    },
    getNamingActive: (sessionId) => namingActiveSessionIds?.has(sessionId) ?? null,
    getSessionObservation: (sessionId) =>
      confirmedSessions.has(sessionId) ? 'live' : 'unverifiable',
    subscribe: dispatch.subscribe,
    subscribeSession: dispatch.subscribeSession,
    stop
  }
}

export function getStructuredAgentSessionStatusFeed(
  target: RuntimeClientTarget
): StructuredAgentSessionStatusFeedOwner {
  const key = structuredAgentSessionStatusFeedKey(target)
  let owner = owners.get(key)
  if (!owner) {
    owner = createOwner(target)
    owners.set(key, owner)
  }
  return owner
}
