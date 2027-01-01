import type { ParsedAgentStatusPayload } from '../agent-status/contracts/agent-status-types'
import type { AgentHookSource } from './transport/agent-hook-relay'
import { isKnownHarnessInjectedUserTurnText } from '../agent-session/journal/harness-injected-user-turns'
import type { ToolSnapshot } from './listener-event'
import { resolvePrompt, resolveToolState, type ExtractedPromptText } from './prompt-fields'
import type { HookListenerState } from './listener-state'
import { extractClaudeToolFields } from './providers/claude/claude-tool-fields'
import { extractCodexToolFields } from './providers/codex/codex-tool-fields'
import { extractAntigravityToolFields } from './providers/antigravity/antigravity-tool-fields'
import { extractAmpToolFields } from './providers/amp/amp-tool-fields'
import { extractOpenCodeToolFields } from './providers/opencode-family/opencode-family-tool-fields'
import { extractCursorToolFields } from './providers/cursor/cursor-tool-fields'
import {
  extractCopilotToolFields,
  normalizeCopilotEventName
} from './providers/copilot/copilot-tool-fields'
import { extractPiToolFields } from './providers/pi-family/pi-family-tool-fields'
import { extractDroidToolFields } from './providers/droid/droid-tool-fields'
import { extractCommandCodeToolFields } from './providers/command-code/command-code-tool-fields'
import { isGrokEvent } from './provider-event-names'
import { extractGrokToolFields } from './providers/grok/grok-tool-fields'
import { extractHermesToolFields } from './providers/hermes/hermes-tool-fields'
import { extractJcodeToolFields } from './providers/jcode/jcode-tool-fields'
import { extractKiroToolFields } from './providers/kiro/kiro-tool-fields'

export type HookNormalizer = (
  state: HookListenerState,
  eventName: unknown,
  promptText: string,
  paneKey: string,
  hookPayload: Record<string, unknown>
) => ParsedAgentStatusPayload | null

/** Share provider boundaries with observation stamping; avoid a second event-name list. */
export function isNewTurnEvent(source: AgentHookSource, eventName: unknown): boolean {
  // Why: exhaustive switch so a new AgentHookSource fails typecheck here instead of falling through to false.
  switch (source) {
    case 'qoder-cn':
    case 'qwen-code':
    case 'qoder':
    case 'claude':
    case 'dsh':
    case 'zcode':
    case 'codex':
      // SessionStart is idle but must clear previous-session tool/prompt caches (STA-3386).
      return eventName === 'SessionStart' || eventName === 'UserPromptSubmit'
    case 'codebuddy':
    case 'kimi':
    case 'muse':
    case 'droid':
    case 'devin':
      return eventName === 'UserPromptSubmit'
    case 'antigravity':
      return eventName === 'PreInvocation'
    case 'amp':
      return eventName === 'agent.start'
    case 'opencode':
    case 'opencode2':
      return eventName === 'SessionStart'
    case 'mimo-code':
    case 'command-code':
      return false
    case 'cursor':
      return eventName === 'beforeSubmitPrompt' || eventName === 'sessionStart'
    case 'pi':
    case 'omp':
    case 'prime-agent':
      return eventName === 'before_agent_start'
    case 'grok':
      return isGrokEvent(eventName, 'user_prompt_submit')
    case 'copilot': {
      const normalizedEventName = normalizeCopilotEventName(eventName)
      return normalizedEventName === 'SessionStart' || normalizedEventName === 'UserPromptSubmit'
    }
    case 'hermes':
      return eventName === 'pre_llm_call' || eventName === 'on_session_start'
    case 'jcode':
      // jcode turn_start precedes generation; session_start clears caches on its separate early path.
      return eventName === 'turn_start'
    case 'kiro':
      // Why: agentSpawn opens a fresh session in the pane, so stale tool/prompt caches go too.
      return (
        eventName === 'agentSpawn' ||
        eventName === 'userPromptSubmit' ||
        eventName === 'UserPromptSubmit'
      )
  }
}

/** Only main-agent turn-end events count; reminders/session events/enrichment merely restate them. */
export function isTurnEndEvent(source: AgentHookSource, eventName: unknown): boolean {
  // Why: exhaustive switch so a new AgentHookSource fails typecheck here instead of falling through to false.
  switch (source) {
    case 'claude':
    case 'qoder':
    case 'qoder-cn':
    case 'qwen-code':
    case 'codebuddy':
    case 'kimi':
    case 'muse':
      return eventName === 'Stop' || eventName === 'StopFailure'
    case 'dsh':
    case 'zcode':
    case 'codex':
    case 'antigravity':
    case 'droid':
    case 'devin':
    case 'command-code':
      return eventName === 'Stop'
    case 'amp':
      return eventName === 'agent.end'
    case 'cursor':
    case 'kiro':
      return eventName === 'stop'
    case 'grok':
      return isGrokEvent(eventName, 'stop', 'stop_failure', 'stop_cancelled')
    case 'copilot':
      return normalizeCopilotEventName(eventName) === 'Stop'
    case 'hermes':
      return eventName === 'post_llm_call'
    case 'jcode':
      return eventName === 'turn_end'
    case 'opencode':
    case 'opencode2':
    case 'mimo-code':
    case 'pi':
    case 'omp':
    case 'prime-agent':
      // Why: their done events are status snapshots or milestones that can repeat within one turn.
      return false
  }
}

export function hasExplicitUserPrompt(
  source: AgentHookSource,
  eventName: unknown,
  extractedPrompt: ExtractedPromptText,
  resolvedPromptText: string,
  hasTranscriptPromptEvidence = false
): boolean {
  if (
    source === 'command-code' &&
    (eventName === 'PreToolUse' || eventName === 'Stop') &&
    (extractedPrompt.source !== 'message' || hasTranscriptPromptEvidence) &&
    resolvedPromptText.trim().length > 0
  ) {
    // Command Code transcript evidence makes prompt submissions explicit despite absent hook fields.
    return true
  }
  if (
    source === 'antigravity' &&
    isNewTurnEvent(source, eventName) &&
    resolvedPromptText.trim().length > 0
  ) {
    return true
  }
  if (
    source === 'jcode' &&
    (eventName === 'turn_start' ||
      eventName === 'pre_tool' ||
      eventName === 'post_tool' ||
      eventName === 'turn_end') &&
    hasTranscriptPromptEvidence &&
    resolvedPromptText.trim().length > 0
  ) {
    // jcode prompts are explicit only with journal evidence.
    return true
  }
  if (extractedPrompt.source === 'role_user_text') {
    return (
      (source === 'opencode' || source === 'opencode2' || source === 'mimo-code') &&
      eventName === 'MessagePart'
    )
  }
  if (extractedPrompt.text.length === 0) {
    return false
  }
  // Known harness tags confer no user-submit telemetry/stickiness; preserve real unknown-tag prompts.
  if (isKnownHarnessInjectedUserTurnText(extractedPrompt.text)) {
    return false
  }
  // message may be status/permission text; it cannot prove submission.
  if (extractedPrompt.source === 'message') {
    return false
  }
  return isNewTurnEvent(source, eventName)
}

export function resolveProviderTurnFields(
  source: AgentHookSource,
  state: HookListenerState,
  paneKey: string,
  eventName: unknown,
  promptText: string,
  hookPayload: Record<string, unknown>
) {
  const options = { resetOnNewTurn: isNewTurnEvent(source, eventName) }
  const snapshot = resolveToolState(
    state,
    paneKey,
    extractToolFields(source, eventName, hookPayload),
    options
  )
  return { prompt: resolvePrompt(state, paneKey, promptText, options), ...snapshot }
}

export function extractToolFields(
  source: AgentHookSource,
  eventName: unknown,
  hookPayload: Record<string, unknown>,
  options?: { grokHome?: string }
): ToolSnapshot {
  // Why: exhaustive switch so a new AgentHookSource fails typecheck here instead of silently routing through OpenCode's extractor.
  switch (source) {
    case 'qoder-cn':
    case 'qwen-code':
    case 'qoder':
    case 'claude':
    case 'codebuddy':
    case 'kimi':
    case 'muse':
    case 'dsh':
    case 'zcode':
    case 'devin':
      // These bridges emit the Claude-compatible tool field names.
      return extractClaudeToolFields(eventName, hookPayload)
    case 'codex':
      return extractCodexToolFields(eventName, hookPayload)
    case 'antigravity':
      return extractAntigravityToolFields(eventName, hookPayload)
    case 'amp':
      return extractAmpToolFields(eventName, hookPayload)
    case 'opencode':
    case 'opencode2':
    case 'mimo-code':
      return extractOpenCodeToolFields(eventName, hookPayload)
    case 'cursor':
      return extractCursorToolFields(eventName, hookPayload)
    case 'pi':
    case 'omp':
    case 'prime-agent':
      return extractPiToolFields(eventName, hookPayload, source)
    case 'droid':
      return extractDroidToolFields(eventName, hookPayload)
    case 'command-code':
      return extractCommandCodeToolFields(eventName, hookPayload)
    case 'grok':
      return extractGrokToolFields(eventName, hookPayload, options?.grokHome)
    case 'copilot':
      return extractCopilotToolFields(normalizeCopilotEventName(eventName), hookPayload)
    case 'hermes':
      return extractHermesToolFields(eventName, hookPayload)
    case 'jcode':
      return extractJcodeToolFields(eventName, hookPayload)
    case 'kiro':
      return extractKiroToolFields(eventName, hookPayload)
  }
}
