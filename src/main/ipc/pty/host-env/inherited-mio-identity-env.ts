// Who an Mio child is: its terminal, pane, chat session, launch, hook channel, bot, agent team, host
// stamp and remote target. Each child gets these from the Mio that starts it. A host process (the
// desktop app, Electron serve, miod, the terminal daemon) is never such a child itself, so any copy it
// inherited names a terminal or agent of whichever Mio launched it, and a child holding it could pass
// as that owner terminal.
import {
  BOT_TOOLS_TOKEN_ENV,
  MCP_TOKEN_ENV,
  MIO_AGENT_SESSION_SPAWN_TOKEN_ENV,
  MIO_AGENT_SESSION_TOOL_TOKEN_ENV,
  REMOTE_RUNTIME_SELECTOR_ENV_KEYS,
  SSH_MCP_TOKEN_ENV
} from '../../../../shared/agent-session/lifecycle/launch/agent-session-caller-env'
import {
  ORCHESTRATION_COMPATIBILITY_ATTACHMENT_ENV,
  ORCHESTRATION_COMPATIBILITY_HOST_ID_ENV,
  ORCHESTRATION_COMPATIBILITY_HOST_INCARNATION_ENV,
  ORCHESTRATION_COMPATIBILITY_HOST_KIND_ENV
} from '../../../../shared/orchestration/orchestration-compatibility-evidence'
import { AGENT_PANE_HOOK_ENV_KEYS, MIO_AGENT_SESSION_CALLER_ENV_KEYS } from './spawn-env-keys'

export { REMOTE_RUNTIME_SELECTOR_ENV_KEYS }

/** Set on an agent-teams leader pane (claude-agent-teams-service.ts). */
export const AGENT_TEAMS_TEAM_ID_ENV = 'MIO_AGENT_TEAMS_TEAM_ID'

export const INHERITED_MIO_IDENTITY_ENV_KEYS = [
  'MIO_TERMINAL_HANDLE',
  ...AGENT_PANE_HOOK_ENV_KEYS,
  ...MIO_AGENT_SESSION_CALLER_ENV_KEYS,
  MIO_AGENT_SESSION_SPAWN_TOKEN_ENV,
  MIO_AGENT_SESSION_TOOL_TOKEN_ENV,
  // A pane's workspace scope (terminal-workspace-scope.ts).
  'MIO_WORKSPACE_ID',
  'MIO_PROJECT_GROUP_ID',
  'MIO_WORKSPACE_ROOT',
  BOT_TOOLS_TOKEN_ENV,
  MCP_TOKEN_ENV,
  SSH_MCP_TOKEN_ENV,
  ...REMOTE_RUNTIME_SELECTOR_ENV_KEYS,
  AGENT_TEAMS_TEAM_ID_ENV,
  'MIO_AGENT_TEAMS_TOKEN',
  'MIO_AGENT_TEAMS_LEADER_PANE',
  'MIO_AGENT_TEAMS_SHIM_DIR',
  // A WSL pane's host stamp (wsl-mio-env.ts).
  ORCHESTRATION_COMPATIBILITY_HOST_KIND_ENV,
  ORCHESTRATION_COMPATIBILITY_HOST_ID_ENV,
  ORCHESTRATION_COMPATIBILITY_HOST_INCARNATION_ENV,
  ORCHESTRATION_COMPATIBILITY_ATTACHMENT_ENV
] as const

/** Also a user's own override (claude-agent-teams-shim-env.ts), so dropped only beside a team's id. */
export const INHERITED_MIO_TEAM_ENV_KEYS = ['MIO_AGENT_TEAMS_SHIM_BIN'] as const

/** Run by each host process before it starts any child, so every spawn path starts from a clean env.
 *  The built Electron main runs the same drop from its banner (config/build-plugins). */
export function dropInheritedMioIdentityEnv(env: NodeJS.ProcessEnv = process.env): void {
  if (env[AGENT_TEAMS_TEAM_ID_ENV]) {
    for (const key of INHERITED_MIO_TEAM_ENV_KEYS) {
      delete env[key]
    }
  }
  for (const key of INHERITED_MIO_IDENTITY_ENV_KEYS) {
    delete env[key]
  }
}
