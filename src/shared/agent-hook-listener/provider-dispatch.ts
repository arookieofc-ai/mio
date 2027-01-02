import { normalizeCompatibleLifecycleEvent } from './providers/compatible-lifecycle-events'

import type { AgentMainAgentStatus } from '../agent-status/lifecycle/main-agent-status'
import type { ParsedAgentStatusPayload } from '../agent-status/contracts/agent-status-types'
import type { AgentHookSource } from './transport/agent-hook-relay'
import { readHostTurnSignals } from './state/agent-hook-turn-end-timing'
import type { AgentHookEventPayload } from './listener-event'
import { readLastCommandCodeUserPromptEntryFromTranscript } from './providers/command-code/command-code-transcript'
import { readGrokHomeEnvelope } from './providers/grok/grok-result-discovery'
import { readFirstString } from './interactive-tool'
import type { HookListenerState } from './listener-state'
import type { ExtractedPromptText } from './prompt-fields'
import { isNewTurnEvent } from './provider-event-routing'
import { readLastUserPromptFromTranscript } from './transcript-lines'
import { readJcodeTurnPrompt } from './providers/jcode/jcode-turn-prompt'
import type { AntigravityTranscriptOrigin } from './pane-provider-session'
import { normalizeAntigravityEvent } from './providers/antigravity/antigravity-events'
import { normalizeAmpEvent } from './providers/amp/amp-events'
import { normalizeClaudeEvent } from './providers/claude/claude-events'
import { normalizeCodexEvent } from './providers/codex/codex-events'
import { codexHookEventForEndedTurn } from './providers/codex/codex-ended-turn-event'
import { codexHookEventForEphemeralThread } from './providers/codex/codex-ephemeral-threads'
import { normalizeOpenCodeFamilyEvent } from './providers/opencode-family/opencode-family-events'
import { normalizeCursorEvent } from './providers/cursor/cursor-events'
import { normalizePiCompatibleEvent } from './providers/pi-family/pi-family-events'
import { restatePiFamilyEventName } from './providers/pi-family/pi-subagent-start-event'
import { normalizeDroidEvent } from './providers/droid/droid-events'
import { normalizeCommandCodeEvent } from './providers/command-code/command-code-events'
import { normalizeGrokEvent } from './providers/grok/grok-events'
import { normalizeCopilotEvent } from './providers/copilot/copilot-events'
import { normalizeHermesEvent } from './providers/hermes/hermes-events'
import { normalizeDevinEvent } from './providers/devin/devin-events'
import { normalizeKimiEvent } from './providers/kimi/kimi-events'
import { normalizeMuseEvent } from './providers/muse/muse-events'
import { normalizeDshEvent } from './providers/dsh/dsh-events'
import { normalizeZCodeEvent } from './providers/zcode/zcode-events'
import { normalizeJcodeEvent } from './providers/jcode/jcode-events'
import { normalizeKiroEvent } from './providers/kiro/kiro-events'

export type ProviderDispatchResult = {
  payload: ParsedAgentStatusPayload | null
  resolvedPromptText: string
  promptInteractionKey?: string
  hasTranscriptPromptEvidence: boolean
  /** The event the payload was normalized as, which a provider may restate (Codex ended turns, Pi subagent starts). */
  eventName: unknown
  hostTurnSignals: Pick<AgentHookEventPayload, 'stopHookActive' | 'nativeTurnKey'>
  /** Full reply text this hook carried, outside the cached tool snapshot; refreshes carry none. */
  replyCandidate: string | undefined
}

/** Exhaustive provider routing with provider-specific transcript locality and attribution. */
export function normalizeProviderEvent(input: {
  state: HookListenerState
  source: AgentHookSource
  eventName: unknown
  promptText: string
  paneKey: string
  hookPayload: Record<string, unknown>
  envelope: Record<string, unknown>
  extractedPrompt: ExtractedPromptText
  previousOpenCodeMainAgent?: AgentMainAgentStatus
  /** A new Claude prompt_id opened the turn on this event. */
  opensTurn?: boolean
  /** First-record transcript classification from readPaneSessionContext for Antigravity hooks. */
  antigravityTranscriptOrigin?: AntigravityTranscriptOrigin
}): ProviderDispatchResult {
  const { state, source, promptText, paneKey, hookPayload, envelope, extractedPrompt } = input
  // Ephemeral side chats share the pane but must not replace its recorded main turn.
  const codexEventName =
    source === 'codex'
      ? codexHookEventForEphemeralThread(state, paneKey, input.eventName, hookPayload)
      : undefined
  let eventName =
    source !== 'codex'
      ? input.eventName
      : codexEventName === undefined
        ? undefined
        : codexHookEventForEndedTurn(state, paneKey, codexEventName, hookPayload)
  let resolvedPromptText = promptText
  let promptInteractionKey: string | undefined
  let hasTranscriptPromptEvidence = false
  let payload: ParsedAgentStatusPayload | null
  state.eventReplyCandidate = undefined

  const args = [state, eventName, promptText, paneKey, hookPayload] as const
  switch (source) {
    case 'qoder':
    case 'qoder-cn':
    case 'codebuddy':
      payload = normalizeCompatibleLifecycleEvent(source, ...args)
      break
    case 'claude':
      payload = normalizeClaudeEvent(...args, input.opensTurn)
      break
    case 'codex':
      payload = normalizeCodexEvent(...args, input.eventName)
      break
    case 'antigravity':
      if (isNewTurnEvent('antigravity', eventName)) {
        resolvedPromptText =
          promptText ||
          readLastUserPromptFromTranscript(
            readFirstString(hookPayload, ['transcriptPath', 'transcript_path'])
          ) ||
          ''
      }
      payload = normalizeAntigravityEvent(...args, input.antigravityTranscriptOrigin)
      break
    case 'amp':
      payload = normalizeAmpEvent(...args)
      break
    case 'opencode':
    case 'opencode2':
    case 'mimo-code': {
      if (extractedPrompt.source === 'role_user_text') {
        const messageId = readFirstString(hookPayload, ['messageID', 'messageId', 'message_id'])
        const prefix = source === 'mimo-code' ? 'mimo-code-message' : `${source}-message`
        promptInteractionKey = messageId ? `${prefix}-${messageId}` : undefined
      }
      payload = normalizeOpenCodeFamilyEvent(source, ...args, input.previousOpenCodeMainAgent)
      break
    }
    case 'cursor':
      payload = normalizeCursorEvent(...args)
      break
    case 'pi':
    case 'omp':
    case 'prime-agent':
      payload = normalizePiCompatibleEvent(
        state,
        source,
        eventName,
        promptText,
        paneKey,
        hookPayload
      )
      eventName = restatePiFamilyEventName(eventName, hookPayload)
      break
    case 'droid':
      payload = normalizeDroidEvent(...args)
      break
    case 'command-code':
    case 'jcode': {
      const transcriptPrompt =
        source === 'jcode'
          ? readJcodeTurnPrompt(state, eventName, paneKey, hookPayload)
          : readLastCommandCodeUserPromptEntryFromTranscript(
              hookPayload.transcript_path ?? hookPayload.transcriptPath
            )
      // Jcode returns null for a miss, Command Code returns undefined.
      hasTranscriptPromptEvidence = transcriptPrompt !== null && transcriptPrompt !== undefined
      promptInteractionKey = transcriptPrompt?.interactionKey
      resolvedPromptText =
        promptText && extractedPrompt.source !== 'message'
          ? promptText
          : (transcriptPrompt?.text ?? '')
      const normalize = source === 'jcode' ? normalizeJcodeEvent : normalizeCommandCodeEvent
      payload = normalize(state, eventName, resolvedPromptText, paneKey, hookPayload)
      break
    }
    case 'grok':
      payload = normalizeGrokEvent(...args, readGrokHomeEnvelope(envelope))
      break
    case 'copilot':
      payload = normalizeCopilotEvent(...args)
      break
    case 'hermes':
      payload = normalizeHermesEvent(...args)
      break
    case 'devin':
      payload = normalizeDevinEvent(...args)
      break
    case 'qwen-code': {
      const normalized = normalizeClaudeEvent(...args)
      payload = normalized ? { ...normalized, agentType: 'qwen-code' } : null
      break
    }
    case 'kimi':
      payload = normalizeKimiEvent(...args)
      break
    case 'muse':
      payload = normalizeMuseEvent(...args)
      break
    case 'dsh':
      payload = normalizeDshEvent(...args)
      break
    case 'zcode':
      payload = normalizeZCodeEvent(...args)
      break
    case 'kiro':
      payload = normalizeKiroEvent(...args)
  }
  const replyCandidate = state.eventReplyCandidate
  state.eventReplyCandidate = undefined

  return {
    payload,
    resolvedPromptText,
    promptInteractionKey,
    hasTranscriptPromptEvidence,
    eventName,
    hostTurnSignals: readHostTurnSignals(source, hookPayload, promptInteractionKey),
    replyCandidate
  }
}
