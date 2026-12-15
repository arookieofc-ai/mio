import { normalizeAgentProviderSession } from '../../../shared/agent-session/lifecycle/agent-session-resume'
import {
  isTurnEndDisposition,
  type HostTurnEndFacts
} from '../../../shared/agent-status/contracts/agent-status-types'
import { isTurnEndedAt } from '../../../shared/agent-hook-listener/state/agent-hook-turn-end-timing'
import {
  normalizeClaudePromptId,
  normalizeGrokPromptId
} from '../../../shared/agent-hook-listener/listener-limits'
import {
  readAgentProcessPresence,
  type AgentProcessPresence
} from '../../../shared/agent-status/process/agent-process-presence'
import { AGENT_HOOK_SPOOL_MAX_AGE_MS } from '../../../shared/agent-hook-listener/transport/agent-hook-spool'
import {
  isAgentHookSource,
  type AgentHookSource
} from '../../../shared/agent-hook-listener/transport/agent-hook-relay'
import {
  readClaudeSettledRequests,
  type ClaudeSettledRequest
} from '../../../shared/agent-hook-listener/claude-settled-permission-requests'

type RemoteEnvelopeFieldInput = {
  worktreeId?: string
  promptInteractionKey?: string
  hookEventName?: string
  source?: unknown
  providerPromptId?: unknown
  grokPromptBoundary?: unknown
  opensTurn?: unknown
  compactTrigger?: unknown
  toolUseId?: string
  claudeSettledRequests?: unknown
  toolAgentId?: string
  teammateName?: string
  toolAgentType?: string
  providerSession?: unknown
  agentPresence?: unknown
  isReplay?: boolean
  turnEndedAt?: unknown
  turnEndDisposition?: unknown
  spooledAgeMs?: unknown
}

export type RemoteAgentStatusEnvelope = RemoteEnvelopeFieldInput & {
  paneKey: string
  tabId?: string
  env?: string
  version?: string
  launchToken?: string
  hostTurnRevision?: unknown
  hasExplicitPrompt?: boolean
  agentPresence?: unknown
  providerSessionOnly?: unknown
  /** Fields shed to fit the relay frame; validate before restoration. */
  shedFields?: unknown
  claudeRunningNonAgentTask?: unknown
  /** Producing peer capabilities; absent on older peers, which use legacy defaults. */
  advertisedAgentStatusCapabilities?: readonly string[]
  statusUnavailable?: unknown
  evidenceAgeMs?: unknown
  payload: unknown
}

export type RemoteEnvelopeFields = {
  hookEventName?: string
  source?: AgentHookSource
  providerPromptId?: string
  grokPromptBoundary?: true
  opensTurn?: true
  /** The execution host's turn-end facts, validated. */
  hostTurnEnd: HostTurnEndFacts
  compactTrigger?: 'manual' | 'auto'
  worktreeId?: string
  promptInteractionKey?: string
  toolUseId?: string
  claudeSettledRequests?: readonly ClaudeSettledRequest[]
  toolAgentId?: string
  teammateName?: string
  toolAgentType?: string
  providerSession?: NonNullable<ReturnType<typeof normalizeAgentProviderSession>>
  agentPresence?: AgentProcessPresence
  spooledAgeMs?: number
}

export function resolveRemoteEvidenceObservedAt(
  envelope: Pick<RemoteAgentStatusEnvelope, 'evidenceAgeMs' | 'spooledAgeMs' | 'isReplay'>
): number | undefined | null {
  const { evidenceAgeMs: age, spooledAgeMs, isReplay } = envelope
  if (
    (age !== undefined && (typeof age !== 'number' || !Number.isSafeInteger(age) || age < 0)) ||
    (spooledAgeMs !== undefined &&
      (isReplay !== true ||
        typeof spooledAgeMs !== 'number' ||
        !Number.isSafeInteger(spooledAgeMs) ||
        spooledAgeMs < 0 ||
        spooledAgeMs > AGENT_HOOK_SPOOL_MAX_AGE_MS))
  ) {
    return null
  }
  return age !== undefined ? Math.max(0, Date.now() - age) : undefined
}

function trimRemoteEnvelopeString(value: unknown): string | undefined {
  return typeof value === 'string' ? value.trim() || undefined : undefined
}

export function normalizeRemoteEnvelopeFields(
  envelope: RemoteEnvelopeFieldInput
): RemoteEnvelopeFields {
  const source = isAgentHookSource(envelope.source) ? envelope.source : undefined
  return {
    hookEventName: trimRemoteEnvelopeString(envelope.hookEventName),
    source,
    providerPromptId:
      source === 'claude'
        ? normalizeClaudePromptId(envelope.providerPromptId)
        : source === 'grok'
          ? normalizeGrokPromptId(envelope.providerPromptId)
          : undefined,
    grokPromptBoundary:
      source === 'grok' && envelope.grokPromptBoundary === true ? true : undefined,
    opensTurn:
      source === 'claude' && envelope.opensTurn === true && envelope.isReplay !== true
        ? true
        : undefined,
    hostTurnEnd: {
      ...(isTurnEndedAt(envelope.turnEndedAt) ? { turnEndedAt: envelope.turnEndedAt } : {}),
      ...(isTurnEndDisposition(envelope.turnEndDisposition)
        ? { turnEndDisposition: envelope.turnEndDisposition }
        : {})
    },
    compactTrigger:
      source === 'claude' &&
      (envelope.compactTrigger === 'manual' || envelope.compactTrigger === 'auto')
        ? envelope.compactTrigger
        : undefined,
    worktreeId:
      envelope.worktreeId !== undefined && envelope.worktreeId.trim().length > 0
        ? envelope.worktreeId.trim()
        : undefined,
    promptInteractionKey: trimRemoteEnvelopeString(envelope.promptInteractionKey),
    toolUseId: trimRemoteEnvelopeString(envelope.toolUseId),
    // Live hooks settle their own requests, except a batch end, which lists the requests it resolved; retained settlements repair replay gaps.
    claudeSettledRequests:
      source !== 'claude'
        ? undefined
        : envelope.isReplay === true
          ? readClaudeSettledRequests(envelope.claudeSettledRequests)
          : envelope.hookEventName === 'PostToolBatch'
            ? readClaudeSettledRequests(envelope.claudeSettledRequests, Number.POSITIVE_INFINITY)
            : undefined,
    toolAgentId: trimRemoteEnvelopeString(envelope.toolAgentId),
    teammateName: trimRemoteEnvelopeString(envelope.teammateName),
    toolAgentType: trimRemoteEnvelopeString(envelope.toolAgentType),
    providerSession: normalizeAgentProviderSession(envelope.providerSession) ?? undefined,
    agentPresence: readAgentProcessPresence(envelope.agentPresence),
    ...(envelope.isReplay === true &&
    typeof envelope.spooledAgeMs === 'number' &&
    Number.isSafeInteger(envelope.spooledAgeMs) &&
    envelope.spooledAgeMs >= 0 &&
    envelope.spooledAgeMs <= AGENT_HOOK_SPOOL_MAX_AGE_MS
      ? { spooledAgeMs: envelope.spooledAgeMs }
      : {})
  }
}
