import { CODEX_ASYNC_QUESTION_TOOL } from '../../native-chat/input/questions/codex-async-question-input'
import { mioCliDisplayToolInput } from '../../cli/mio-cli-display-command'

// Share the `tool: input` line across agent rows, child rows and activity threads.

type AgentToolPreviewFields = { toolName?: string | null; toolInput?: string | null }

function trimmedString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

/** Only OSC 7501 programs may show bare input as their message; an agent’s orphaned tool argument needs a tool name.
 *  A permission ask leaves `shortensMioPath` off, so it names the program that would run. */
export function agentToolPreviewInput(
  entry: AgentToolPreviewFields,
  allowsBareInput: boolean,
  shortensMioPath = false
): string {
  const toolName = trimmedString(entry.toolName)
  const rawInput = trimmedString(entry.toolInput)
  if (!rawInput || (!toolName && !allowsBareInput)) {
    return ''
  }
  return mioCliDisplayToolInput(toolName, rawInput, shortensMioPath)
}

/** Codex's question tool id would push the question out of a narrow row. */
export function agentToolDisplayName(toolName: string | null | undefined): string {
  const name = trimmedString(toolName)
  return name === CODEX_ASYNC_QUESTION_TOOL ? 'question' : name
}

export function formatAgentToolPreviewLine(
  entry: AgentToolPreviewFields,
  allowsBareInput: boolean,
  shortensMioPath = false
): string {
  const toolName = agentToolDisplayName(entry.toolName)
  const toolInput = agentToolPreviewInput(entry, allowsBareInput, shortensMioPath)
  if (toolName && toolInput) {
    return `${toolName}: ${toolInput}`
  }
  return toolName || toolInput
}
