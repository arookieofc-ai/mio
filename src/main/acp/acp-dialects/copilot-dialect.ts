import type { ToolCallUpdate } from '../generated/acp-protocol.generated'
import {
  ACP_FORM_ELICITATION_METHOD,
  acpFormElicitationPresentation
} from '../requests/acp-form-elicitation'
import { isAcpUrlElicitation } from '../requests/acp-url-elicitation'
import type { AcpDialect } from './acp-dialect'

type CopilotToolResult = {
  content: string
  contents?: { type: string; exitCode?: number }[]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function copilotToolResult(value: unknown): CopilotToolResult | null {
  if (!isRecord(value)) {
    return null
  }
  const record = value
  if (typeof record.content !== 'string') {
    return null
  }
  if (record.contents === undefined) {
    return { content: record.content }
  }
  if (!Array.isArray(record.contents)) {
    return null
  }
  const contents: { type: string; exitCode?: number }[] = []
  for (const entry of record.contents) {
    if (!isRecord(entry)) {
      return null
    }
    if (typeof entry.type !== 'string') {
      return null
    }
    if (
      entry.exitCode !== undefined &&
      (typeof entry.exitCode !== 'number' || !Number.isInteger(entry.exitCode))
    ) {
      return null
    }
    contents.push({
      type: entry.type,
      ...(entry.exitCode === undefined ? {} : { exitCode: entry.exitCode })
    })
  }
  return { content: record.content, contents }
}

const SHELL_EXIT_TRAILER = /\n?<shellId: [^>\n]+ completed with exit code -?\d+>\s*$/u

// Results arrive as { content, detailedContent, contents } and repeat `content` as a text block.
function normalizeToolUpdate(update: ToolCallUpdate): ToolCallUpdate {
  const result = copilotToolResult(update.rawOutput)
  if (!result) {
    return update
  }
  const exitCode = result.contents?.find((entry) => entry.type === 'shell_exit')?.exitCode
  const stdout =
    exitCode === undefined ? result.content : result.content.replace(SHELL_EXIT_TRAILER, '')
  return {
    ...update,
    rawOutput: { stdout, ...(exitCode === undefined ? {} : { exitCode }) },
    content: update.content?.filter(
      (block) =>
        !(
          block.type === 'content' &&
          block.content.type === 'text' &&
          block.content.text === result.content
        )
    )
  }
}

// Copilot lists skills among its commands, each with this input hint whatever its own.
const SKILL_INPUT_HINT = 'instructions for the skill'

const COPILOT_AGENT_MODE_ID = 'https://agentclientprotocol.com/protocol/session-modes#agent'
const COPILOT_PLAN_MODE_ID = 'https://agentclientprotocol.com/protocol/session-modes#plan'

export const COPILOT_ACP_DIALECT: AcpDialect = {
  probesModelEfforts: 'on-demand',
  interactionModes: { default: COPILOT_AGENT_MODE_ID, plan: COPILOT_PLAN_MODE_ID },
  // Copilot registers ask_user only when initialize advertises form elicitation.
  clientCapabilities: { elicitation: { form: {} } },
  // ask_user tells the model its choice fields also take a typed answer.
  request: (method, params) =>
    method === ACP_FORM_ELICITATION_METHOD && !isAcpUrlElicitation(params)
      ? acpFormElicitationPresentation(params, { writeIns: true })
      : undefined,
  normalizeToolUpdate,
  skillDescription: ({ description, input }) =>
    input?.hint === SKILL_INPUT_HINT ? description : null,
  // These switch Copilot to approving everything itself, behind the chat's permission mode.
  withheldCommands: ['allow-all', 'permissions', 'autopilot']
}
