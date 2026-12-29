import type { ToolCallUpdate } from '../generated/acp-protocol.generated'
import { readAcpPermissionRequest } from '../protocol/acp-permission-requests'
import {
  acpToolContentText,
  withAcpShellResult,
  withoutAcpToolText
} from '../protocol/acp-tool-content'
import { acpPermissionPresentation } from '../requests/acp-timeline-requests'
import { acpReplyNoticeFailure } from './acp-reply-notice-failure'
import { hermesChildUpdate } from './hermes-child-sessions'
import type { AcpCompactionReply, AcpDialect, AcpRequestPresentation } from './acp-dialect'

const TOOL_TITLE = /^([a-z][a-z0-9_]*)(?::\s+([\s\S]+)|$)/u
const COMMAND_PREVIEW = /^\$ ([\s\S]+)$/u
// Hermes renders a terminal result as markdown bullets: output (when any), exit code, then notes.
// Other notes, such as where truncated output was saved, keep Hermes' own rendering.
const TERMINAL_RESULT =
  /^terminal result\n(?:- \*\*output:\*\* ([\s\S]*?)\n)?- \*\*exit_code:\*\* (-?\d+)(?:\n- \*\*(?:approval|error):\*\* [^\n]*)*$/u
const EXIT_CODE_LINE = '\n- **exit_code:** '
// Hermes' own notice, never the model's words: it opens the reply of a prompt it refused.
const NO_PROVIDER = /^(?:\u26A0\uFE0F )?Hermes is not connected to any AI provider yet\./u
const COMPRESSION_SKIPPED =
  /^(?:No changes from compression|Compression refused|Nothing to compress|Preview\b)/u
const COMPRESSION_FAILED = /^(?:\u274C |\u26A0\uFE0F )?Compression (?:aborted|failed)\b/u
// Questions and model-switch confirmations arrive as permission requests; only the person answers.
const DECISION_REQUEST = /^(?:clarify|model-confirm)-/u

function firstText(update: ToolCallUpdate): string | undefined {
  return update.content?.map(acpToolContentText).find(Boolean)
}

// Calls carry no arguments: a command is only in its `$ <command>` preview, a target only in locations.
function runningCall(update: ToolCallUpdate): ToolCallUpdate {
  if (update.rawInput !== undefined) {
    return update
  }
  const preview = update.kind === 'execute' ? firstText(update) : undefined
  const command = preview ? COMMAND_PREVIEW.exec(preview)?.[1] : undefined
  if (preview && command) {
    return {
      ...update,
      rawInput: { command },
      content: withoutAcpToolText(update.content, preview)
    }
  }
  const path = update.locations?.[0]?.path
  if (path) {
    return { ...update, rawInput: { path } }
  }
  // Some calls name their target only in the title, which `toolName` reduces to the tool.
  const target = update.title ? TOOL_TITLE.exec(update.title)?.[2] : undefined
  return target ? { ...update, rawInput: target } : update
}

function normalizeToolUpdate(update: ToolCallUpdate): ToolCallUpdate {
  if (update.status !== 'completed' && update.status !== 'failed') {
    return runningCall(update)
  }
  const text = firstText(update)
  // Output that prints the exit-code line itself is ambiguous; keep Hermes' own rendering.
  const result =
    text?.startsWith('terminal result\n') &&
    text.indexOf(EXIT_CODE_LINE) === text.lastIndexOf(EXIT_CODE_LINE)
      ? TERMINAL_RESULT.exec(text)
      : null
  if (!text || !result) {
    return update
  }
  return withAcpShellResult(update, { stdout: result[1] ?? '', exitCode: Number(result[2]) }, text)
}

function compactionReply(text: string): AcpCompactionReply | undefined {
  const reply = text.trim()
  return COMPRESSION_SKIPPED.test(reply)
    ? { outcome: 'skipped', detail: reply }
    : COMPRESSION_FAILED.test(reply)
      ? { outcome: 'failed', detail: reply }
      : undefined
}

function decisionRequest(method: string, params: unknown): AcpRequestPresentation | undefined {
  const request =
    method === 'session/request_permission' ? readAcpPermissionRequest(params, () => {}) : null
  return request && DECISION_REQUEST.test(request.toolCall.toolCallId)
    ? acpPermissionPresentation(params)
    : undefined
}

// oxlint-disable-next-line no-control-regex -- Python str.strip() consumes U+001C-U+001F and keeps U+FEFF.
const STEER_SPACE = /[\p{White_Space}\u001C-\u001F]/u

export const HERMES_ACP_DIALECT: AcpDialect = {
  clientCapabilities: { subagents: {} },
  steerCommand: {
    receipt(text) {
      // Match Python's 80-code-point preview, including astral characters and line breaks.
      let end = text.length
      while (end > 0 && STEER_SPACE.test(text.charAt(end - 1))) {
        end -= 1
      }
      const preview = text.slice(0, end).replace(/^(.{80}).+$/su, '$1...')
      return `⏩ Steer queued for the active turn: ${preview}`
    }
  },
  normalizeToolUpdate,
  // Titles are `<tool>: <preview>`; the preview is the call's input, not its name.
  toolName: (update) => (update.title ? TOOL_TITLE.exec(update.title)?.[1] : undefined),
  // A signed-out prompt replies with this sentence, then fails with a generic admitted_turn_failed.
  notification: (method, params) =>
    hermesChildUpdate(method, params) ??
    acpReplyNoticeFailure(method, params, NO_PROVIDER, { notSignedIn: true }),
  compactCommand: '/compress',
  // Mio's /compact runs /compress, and /reset would empty the session under the chat's transcript.
  withheldCommands: ['compress', 'reset'],
  compactionReply,
  request: decisionRequest,
  reopenMovesSession: true
}
