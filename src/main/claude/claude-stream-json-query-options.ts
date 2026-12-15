import type {
  CanUseTool,
  OnElicitation,
  OnUserDialog,
  Options as ClaudeAgentSdkOptions
} from '@anthropic-ai/claude-agent-sdk'
import { withMioClaudeChatEntrypoint } from '../../shared/agent-launch/startup/claude-chat-entrypoint'
import type { ClaudeCodeProcessSpawn } from './child-process/claude-agent-sdk-process-spawn'
import type { ClaudeStructuredSdkOptions } from './structured/launch/claude-structured-launch-resolution'

type ClaudeStreamJsonQueryLaunch = {
  options: ClaudeStructuredSdkOptions
  cwd: string
  pathToClaudeCodeExecutable: string
}

type ClaudeStreamJsonInteractionHandlers = {
  canUseTool?: CanUseTool
  onElicitation?: OnElicitation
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
    env: withMioClaudeChatEntrypoint(env, process.platform),
    pathToClaudeCodeExecutable: launch.pathToClaudeCodeExecutable,
    spawnClaudeCodeProcess: spawn,
    ...(handlers.canUseTool ? { canUseTool: handlers.canUseTool } : {}),
    ...(handlers.onElicitation ? { onElicitation: handlers.onElicitation } : {}),
    ...(handlers.onUserDialog ? { onUserDialog: handlers.onUserDialog } : {})
  }
}
