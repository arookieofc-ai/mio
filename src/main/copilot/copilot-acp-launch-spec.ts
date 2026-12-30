import { copilotUserHome, resolveCopilotUserLaunchArgs } from './copilot-acp-user-launch-args'
import { join } from 'node:path'
import type { AcpLaunchSpec } from '../acp/launch/acp-launch-contract'
import { COPILOT_ACP_DIALECT } from '../acp/acp-dialects/copilot-dialect'
import {
  nativeCliAccountBinding,
  scrubNativeCliEnvironment
} from '../acp/launch/acp-account-binding'
import { deliverCopilotInstructions } from '../acp/launch/acp-instructions'
import { loadCopilotSkillRoots } from '../acp/launch/acp-skill-roots'
import { agentSessionSetupFor } from '../../shared/agent-session/lifecycle/launch/agent-session-setup-commands'
import { deleteEnvKeys } from '../provider-process/provider-process-launch'
import {
  resumeInvocationFromOptions,
  sessionFileResumeTargetMatches,
  type StructuredAgentSessionHistory
} from '../native-chat/conversation-adoption/structured-agent-cli-conversations'
import { discardCopilotListingSession } from './copilot-listing-session-discard'

// Chats and terminals share Copilot's session store; `--resume` also takes ID prefixes.
const COPILOT_SESSION_HISTORY: StructuredAgentSessionHistory = {
  rowAgents: ['copilot'],
  rowSessionId: (link) => link.handle.nativeId,
  parseResumeArgs: (args) =>
    resumeInvocationFromOptions(args, {
      targetless: ['--continue'],
      markers: ['-r', '--resume', '--session-id']
    }),
  resumeTargetMatches: sessionFileResumeTargetMatches
}

// Allow-all bypasses Ask, and assisted approval prevents Copilot ACP from starting.
const COPILOT_PERMISSION_ENV = ['COPILOT_ALLOW_ALL', 'COPILOT_ASSISTED_APPROVAL'] as const

export const COPILOT_LAUNCH_SPEC: AcpLaunchSpec = {
  agent: 'copilot',
  command: 'copilot',
  // No bypass flag; full access approves permission requests individually.
  args: () => ['--acp'],
  userLaunchArgs: (tokens, env) => resolveCopilotUserLaunchArgs(tokens, copilotUserHome(env)),
  env: {},
  scrubEnvironment: (env) => {
    deleteEnvKeys(env, COPILOT_PERMISSION_ENV)
    return [...COPILOT_PERMISSION_ENV, ...scrubNativeCliEnvironment('copilot', env)]
  },
  dialect: COPILOT_ACP_DIALECT,
  loginCommand: agentSessionSetupFor('copilot')?.loginCommand ?? [],
  account: nativeCliAccountBinding('copilot'),
  modelConfigFiles: ({ env }) =>
    env.COPILOT_HOME ? [join(env.COPILOT_HOME, 'providers.json')] : [],
  // The install script's default prefix for a non-root user.
  installDirectories: ({ homePath }) => [join(homePath, '.local', 'bin')],
  // Earlier ACP sessions ran without the enterprise's managed settings (policy, MCP, permissions).
  minimumVersions: ['1.0.88'],
  // Only a session lists the models a plan allows, and Copilot cannot delete sessions over ACP,
  // so it lists in a private temp folder on demand and removes that session's files after exit.
  modelDiscovery: {
    kind: 'session',
    listingNamesConfiguredModel: false,
    inPrivateFolder: true,
    listsOnDemand: true,
    discardSession: discardCopilotListingSession
  },
  skillRoots: loadCopilotSkillRoots,
  instructions: deliverCopilotInstructions,
  compaction: true,
  compactionInstructions: true,
  transcriptImport: null,
  sessionHistory: COPILOT_SESSION_HISTORY,
  // No session/delete: a naming task's session would land in the user's Copilot history.
  keepsEverySession: true
}
