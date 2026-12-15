import type {
  CanUseTool,
  OnElicitation,
  OnUserDialog,
  Options as ClaudeAgentSdkOptions
} from '@anthropic-ai/claude-agent-sdk'
import type { ClaudeCodeProcessSpawn } from './child-process/claude-agent-sdk-process-spawn'
import type { ClaudeStructuredSdkOptions } from './structured/launch/claude-structured-launch-resolution'

type ClaudeStreamJsonQueryLaunch = {
  options: ClaudeStructuredSdkOptions
  cwd: string
  pathToClaudeCodeExecutable: string
}

export type ClaudeStreamJsonInteractionHandlers = {
  /** The SDK handles request IDs, aborts and deduplication; cannot combine with permissionPromptToolName. */
  canUseTool?: CanUseTool
  /** An MCP server's request for input; without it the SDK declines every one. */
  onElicitation?: OnElicitation
  /** `request_user_dialog` control; the CLI only emits kinds declared in `supportedDialogKinds`. */
  onUserDialog?: OnUserDialog
}

export function claudeStreamJsonQueryOptions(
  launch: ClaudeStreamJsonQueryLaunch,
  handlers: ClaudeStreamJsonInteractionHandlers,
  env: Record<string, string>,
  spawn: ClaudeCodeProcessSpawn['spawn']
): ClaudeAgentSdkOptions {
  return {
    ...launch.options,
    cwd: launch.cwd,
    env,
    pathToClaudeCodeExecutable: launch.pathToClaudeCodeExecutable,
    spawnClaudeCodeProcess: spawn,
    ...(handlers.canUseTool ? { canUseTool: handlers.canUseTool } : {}),
    ...(handlers.onElicitation ? { onElicitation: handlers.onElicitation } : {}),
    ...(handlers.onUserDialog ? { onUserDialog: handlers.onUserDialog } : {})
  }
}
