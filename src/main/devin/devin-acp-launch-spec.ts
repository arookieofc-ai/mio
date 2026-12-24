import { join } from 'node:path'
import type { AcpLaunchSpec } from '../acp/launch/acp-launch-contract'
import { DEVIN_ACP_DIALECT } from '../acp/acp-dialects/devin-dialect'
import { nativeCliOverrides } from '../../shared/agent-launch/environment/native-cli-account-environment'
import { hasAppEnvironment } from '../../shared/app-lifecycle/app-environment'
import { overlayEnvironmentVariables } from '../../shared/shell/launch/environment-overlay'
import { getManagedDataAccountService } from '../managed-data-accounts/service'
import { windowsDevinLaunchEnvironment } from '../managed-data-accounts/devin-profile'
import { deleteEnvKeys } from '../provider-process/provider-process-launch'
import { directoryAccountBinding } from '../acp/launch/acp-account-binding'
import { deliverDevinInstructions } from '../acp/launch/acp-instructions'
import { agentSessionSetupFor } from '../../shared/agent-session/lifecycle/launch/agent-session-setup-commands'
import { windowsLocalAppDataBinDirectories } from '../acp/launch/acp-windows-install-directories'
import {
  resumeInvocationFromOptions,
  type StructuredAgentSessionHistory
} from '../native-chat/conversation-adoption/structured-agent-cli-conversations'

// Chats and terminals share Devin's session store; `--resume` reopens a session by its id.
const DEVIN_SESSION_HISTORY: StructuredAgentSessionHistory = {
  rowAgents: ['devin'],
  rowSessionId: (link) => link.handle.nativeId,
  parseResumeArgs: (args) =>
    resumeInvocationFromOptions(args, {
      targetless: ['-c', '--continue'],
      markers: ['-r', '--resume']
    })
}

const homeVariable = process.platform === 'win32' ? 'APPDATA' : 'XDG_DATA_HOME'
const systemAccount = directoryAccountBinding(homeVariable, (home) =>
  process.platform === 'win32' ? join(home, 'AppData', 'Roaming') : join(home, '.local', 'share')
)

export const DEVIN_LAUNCH_SPEC: AcpLaunchSpec = {
  agent: 'devin',
  command: 'devin',
  // A configured daemon would own the session and keep the environment of the chat that started it.
  args: () => ['acp', '--process-model', 'in-process'],
  env: {},
  dialect: DEVIN_ACP_DIALECT,
  loginCommand: agentSessionSetupFor('devin')?.loginCommand ?? [],
  account: {
    pin: systemAccount.pin,
    resolve: async (input) => {
      const selected = hasAppEnvironment()
        ? await getManagedDataAccountService().launchEnvironment('devin')
        : undefined
      const path = selected?.XDG_DATA_HOME
      return path ? { variable: homeVariable, path } : systemAccount.resolve(input)
    },
    environment: async (home, env) => {
      const pinned = systemAccount.environment(home, env)
      const path = pinned[homeVariable]
      if (
        process.platform !== 'win32' ||
        !hasAppEnvironment() ||
        !getManagedDataAccountService().isManagedCliHome('devin', path)
      ) {
        return pinned
      }
      return overlayEnvironmentVariables(
        env,
        await windowsDevinLaunchEnvironment(path),
        process.platform
      )
    }
  },
  scrubEnvironment: (env) => {
    if (
      process.platform === 'win32' ||
      !hasAppEnvironment() ||
      !env.XDG_DATA_HOME ||
      !getManagedDataAccountService().isManagedCliHome('devin', env.XDG_DATA_HOME)
    ) {
      return []
    }
    deleteEnvKeys(env, nativeCliOverrides.devin)
    return nativeCliOverrides.devin
  },
  // The installers' default locations.
  installDirectories: ({ env, homePath }) =>
    process.platform === 'win32'
      ? windowsLocalAppDataBinDirectories(env, homePath, 'devin\\cli')
      : [join(homePath, '.local', 'bin')],
  // The release checked live with these modes, model select and `--process-model`.
  minimumVersions: ['3000.14.30821'],
  // Devin enforces its own modes. Its Ask is read-only, as close as it comes to asking before edits.
  permissionModeConfig: {
    values: { ask: 'ask', 'accept-edits': 'accept-edits', auto: 'smart', 'full-access': 'bypass' }
  },
  // Session discovery deletes its listing session.
  modelDiscovery: { kind: 'session', listingNamesConfiguredModel: false },
  botToolsOff: "Devin doesn't load the tools Mio passes to its chats",
  instructions: deliverDevinInstructions,
  instructionsInWorkspace: true,
  compaction: true,
  transcriptImport: null,
  sessionHistory: DEVIN_SESSION_HISTORY
}
