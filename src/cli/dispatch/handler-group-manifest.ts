import { commandKeys } from '../discovery/command-spec'
import { ARTIFACT_COMMAND_SPECS } from '../specs/artifacts'
import { AUTOMATION_COMMAND_SPECS } from '../specs/automations'
import { PROJECT_COMMAND_SPECS } from '../specs/project'
import { REPO_COMMAND_SPECS } from '../specs/repo'
import { ORCHESTRATION_COMMAND_SPECS } from '../specs/orchestration'
import { EMULATOR_COMMAND_SPECS } from '../specs/emulator'
import { COMPUTER_COMMAND_SPECS } from '../specs/computer'
import type { CommandHandler } from './dispatch'
import { AUTH_HANDLER_GROUP } from '../accounts/auth-handler-group'
import { BOT_HANDLER_GROUPS } from '../bots/bot-handler-groups'
import { BROWSER_HANDLER_GROUPS } from '../browser/browser-handler-groups'
import { JIRA_HANDLER_GROUP } from '../jira/jira-handler-group'
import { LINEAR_HANDLER_GROUP } from '../linear/linear-handler-group'
import { REFERENCE_HANDLER_GROUP } from '../references/reference-handler-group'
import { SERVE_PAIRING_HANDLER_GROUPS } from '../server/serve-pairing-handler-groups'
import { PLUGIN_HANDLER_GROUPS } from '../plugins/plugin-handler-groups'
import { HOST_HANDLER_GROUPS } from '../hosts/host-handler-groups'
import { WORKTREE_HANDLER_GROUPS } from '../workspaces/worktree-handler-groups'
import { MCP_HANDLER_GROUPS } from '../mcp/mcp-handler-groups'

export type HandlerGroup = {
  name: string
  // Eager keys allow routing and duplicate checks without importing each handler graph.
  keys: readonly string[]
  load: () => Promise<Record<string, CommandHandler>>
}

export const HANDLER_GROUPS: readonly HandlerGroup[] = [
  JIRA_HANDLER_GROUP,
  LINEAR_HANDLER_GROUP,
  REFERENCE_HANDLER_GROUP,
  {
    name: 'core',
    keys: ['claude-teams', 'open', 'serve', 'status'],
    load: async () => (await import('../runtime/commands/cli-lifecycle-handlers.js')).CORE_HANDLERS
  },
  ...SERVE_PAIRING_HANDLER_GROUPS,
  {
    name: 'serve-reset-identity',
    keys: ['serve reset-identity'],
    load: async () =>
      (await import('../server/serve-reset-identity.js')).SERVE_RESET_IDENTITY_HANDLERS
  },
  {
    name: 'serve-service',
    keys: ['serve service install', 'serve service status', 'serve service uninstall'],
    load: async () => (await import('../server/serve-service.js')).SERVE_SERVICE_HANDLERS
  },
  {
    name: 'account',
    keys: ['account add', 'account list', 'account select', 'account rm'],
    load: async () => (await import('../accounts/account.js')).ACCOUNT_HANDLERS
  },
  AUTH_HANDLER_GROUP,
  {
    name: 'artifacts',
    keys: commandKeys(ARTIFACT_COMMAND_SPECS),
    load: async () => (await import('../artifacts/artifacts.js')).ARTIFACT_HANDLERS
  },
  {
    name: 'automations',
    keys: commandKeys(AUTOMATION_COMMAND_SPECS),
    load: async () => (await import('../automations/automations.js')).AUTOMATION_HANDLERS
  },
  {
    name: 'project',
    keys: commandKeys(PROJECT_COMMAND_SPECS),
    load: async () => (await import('../projects/project.js')).PROJECT_HANDLERS
  },
  {
    name: 'repo',
    keys: commandKeys(REPO_COMMAND_SPECS),
    load: async () => (await import('../projects/repo.js')).REPO_HANDLERS
  },
  ...WORKTREE_HANDLER_GROUPS,
  {
    name: 'file',
    keys: ['file open', 'file diff', 'file open-changed', 'file semantic', 'file context'],
    load: async () => (await import('../files/file.js')).FILE_HANDLERS
  },
  {
    name: 'terminal',
    keys: [
      'terminal list',
      'terminal show',
      'terminal read',
      'terminal send',
      'terminal wait',
      'terminal stop',
      'terminal rename',
      'terminal set-pane-title',
      'terminal create',
      'terminal switch',
      'terminal close',
      'terminal split'
    ],
    load: async () => (await import('../terminals/terminal.js')).TERMINAL_HANDLERS
  },
  ...BROWSER_HANDLER_GROUPS,
  {
    name: 'orchestration',
    keys: commandKeys(ORCHESTRATION_COMMAND_SPECS),
    load: async () =>
      (await import('../orchestration/orchestration-handlers.js')).ORCHESTRATION_HANDLERS
  },
  {
    name: 'emulator',
    keys: commandKeys(EMULATOR_COMMAND_SPECS),
    load: async () => (await import('../emulator/emulator.js')).EMULATOR_HANDLERS
  },
  {
    name: 'computer',
    keys: commandKeys(COMPUTER_COMMAND_SPECS),
    load: async () => (await import('../computer/computer.js')).COMPUTER_HANDLERS
  },
  ...MCP_HANDLER_GROUPS,
  {
    name: 'agent-hooks',
    keys: ['agent hooks prepare-codex', 'agent hooks status', 'agent hooks off', 'agent hooks on'],
    load: async () => (await import('../agents/agent-hooks.js')).AGENT_HOOK_HANDLERS
  },
  {
    name: 'agent-launch',
    keys: ['agent launch'],
    load: async () => (await import('../agents/agent-launch.js')).AGENT_LAUNCH_HANDLERS
  },
  {
    name: 'installed-agents',
    keys: ['agent installed'],
    load: async () => (await import('../agents/installed-agents.js')).INSTALLED_AGENT_HANDLERS
  },
  {
    name: 'agent-models',
    keys: ['agent models'],
    load: async () => (await import('../agents/agent-models.js')).AGENT_MODEL_HANDLERS
  },
  {
    name: 'agent-conversations',
    keys: ['agent list', 'agent show', 'agent read'],
    load: async () => (await import('../agents/agent-conversations.js')).AGENT_CONVERSATION_HANDLERS
  },
  {
    name: 'chat',
    keys: ['chat rename'],
    load: async () => (await import('../agents/chat.js')).CHAT_HANDLERS
  },
  ...BOT_HANDLER_GROUPS,
  {
    name: 'profile-state',
    keys: ['profile state exports', 'profile state rollback'],
    load: async () => (await import('../profiles/profile-state.js')).PROFILE_STATE_HANDLERS
  },
  {
    name: 'diagnostics',
    keys: ['diagnostics memory', 'terminal-daemon status', 'terminal-daemon restart'],
    load: async () => (await import('../diagnostics/diagnostics.js')).DIAGNOSTICS_HANDLERS
  },
  {
    name: 'trace',
    keys: ['trace show', 'trace logs', 'trace list'],
    load: async () => (await import('../trace/trace.js')).TRACE_HANDLERS
  },
  {
    name: 'speech',
    keys: ['speech openai-key status', 'speech openai-key set', 'speech openai-key clear'],
    load: async () => (await import('../speech/speech.js')).SPEECH_HANDLERS
  },
  {
    name: 'introspection',
    keys: ['agent-context'],
    load: async () =>
      (await import('../discovery/agent-context-handlers.js')).INTROSPECTION_HANDLERS
  },
  ...HOST_HANDLER_GROUPS,
  {
    name: 'skill-sharing',
    keys: ['skills installed', 'skills share'],
    load: async () => (await import('../skills/skill-sharing.js')).SKILL_SHARING_HANDLERS
  },
  ...PLUGIN_HANDLER_GROUPS,
  {
    name: 'skills',
    keys: ['skills list', 'skills get', 'skills install', 'skills update'],
    load: async () => (await import('../skills/skills.js')).SKILL_HANDLERS
  },
  {
    name: 'search',
    keys: ['search'],
    load: async () => (await import('../session-search/search.js')).SEARCH_HANDLERS
  },
  {
    name: 'ports',
    keys: ['ports'],
    load: async () => (await import('../workspace-ports/ports.js')).PORTS_HANDLERS
  }
]
