import { codebuddyHookService } from '../../codebuddy/hook-service'
import { qwenCodeHookService } from '../../qwen-code/hook-service'
import { qoderCnHookService, qoderHookService } from '../../qoder/hook-service'
import type { AgentHookInstallStatus } from '../../../shared/agent-hook-listener/configuration/agent-hook-types'
import type { HookInstallAgent } from '../../../shared/telemetry/schemas/telemetry-daemon-event-schemas'
import { ampHookService } from '../../amp/hook-service'
import { antigravityHookService } from '../../antigravity/hook-service'
import { claudeHookService } from '../../claude/hook-service'
import { codexHookService } from '../../codex/hooks/installation/hook-service'
import { commandCodeHookService } from '../../command-code/hook-service'
import { copilotHookService } from '../../copilot/hook-service'
import { cursorHookService } from '../../cursor/hook-service'
import { devinHookService } from '../../devin/hook-service'
import { dshHookService } from '../../dsh/hook-service'
import { droidHookService } from '../../droid/hook-service'
import { grokHookService } from '../../grok/hook-service'
import { hermesHookService } from '../../hermes/hook-service'
import { jcodeHookService } from '../../jcode/hook-service'
import { kimiHookService } from '../../kimi/hook-service'
import { kiroHookService } from '../../kiro/hook-service'
import { museHookService } from '../../muse/hook-service'
import { openClaudeHookService } from '../../openclaude/hook-service'
import { zcodeHookService } from '../../zcode/hook-service'

export type ManagedAgentHookInstallOptions = {
  userInitiated?: boolean
  cliVersion?: string
  shouldContinue?: () => boolean
}
export type ManagedAgentHookInstaller = readonly [
  HookInstallAgent,
  (
    options?: ManagedAgentHookInstallOptions
  ) => AgentHookInstallStatus | Promise<AgentHookInstallStatus>
]
type HookStatusService = {
  remove(): AgentHookInstallStatus | Promise<AgentHookInstallStatus>
  getStatus(): AgentHookInstallStatus | Promise<AgentHookInstallStatus>
}

type HookService =
  | HookStatusService
  | (HookStatusService & { refreshManagedScripts(): Promise<void> })

type HookProvider =
  | readonly [
      HookInstallAgent,
      HookService & { install: () => ReturnType<ManagedAgentHookInstaller[1]> }
    ]
  | readonly [HookInstallAgent, HookService, ManagedAgentHookInstaller[1]]

const commandCode = ['command-code', commandCodeHookService] as const
const grok = [
  'grok',
  grokHookService,
  (options) => grokHookService.install(options)
] as const satisfies HookProvider

const providersBeforeCommandCodeAndGrok: readonly HookProvider[] = [
  [
    'claude',
    claudeHookService,
    (options) => claudeHookService.install({ claudeVersion: options?.cliVersion })
  ],
  ['openclaude', openClaudeHookService],
  ['codex', codexHookService, () => codexHookService.reconcileHooks()],
  ['qoder', qoderHookService],
  ['qoder-cn', qoderCnHookService],
  ['qwen-code', qwenCodeHookService],
  ['codebuddy', codebuddyHookService],
  ['antigravity', antigravityHookService, (options) => antigravityHookService.install(options)],
  ['amp', ampHookService, (options) => ampHookService.install(options)],
  ['cursor', cursorHookService],
  ['droid', droidHookService]
]
const providersAfterCommandCodeAndGrok: readonly HookProvider[] = [
  ['copilot', copilotHookService],
  ['hermes', hermesHookService],
  ['devin', devinHookService],
  ['kimi', kimiHookService],
  ['muse', museHookService],
  ['zcode', zcodeHookService],
  ['dsh', dshHookService],
  ['jcode', jcodeHookService],
  ['kiro', kiroHookService]
]
const providers = [
  ...providersBeforeCommandCodeAndGrok,
  commandCode,
  grok,
  ...providersAfterCommandCodeAndGrok
]

export const MANAGED_AGENT_HOOK_INSTALLERS = providers.map<ManagedAgentHookInstaller>((entry) => [
  entry[0],
  entry.length === 3 ? entry[2] : () => entry[1].install()
])

// Refresh shared launchers even after CLI removal; Amp/Hermes manage provider-native plugins separately.
export const MANAGED_AGENT_HOOK_SCRIPT_REFRESHERS = providers.flatMap<
  readonly [HookInstallAgent, () => Promise<void>]
>(([agent, service]) =>
  'refreshManagedScripts' in service ? [[agent, () => service.refreshManagedScripts()]] : []
)

export const MANAGED_AGENT_HOOK_REMOVERS = providers.map<
  readonly [HookInstallAgent, HookStatusService['remove']]
>(([agent, service]) => [agent, () => service.remove()])

export const MANAGED_AGENT_HOOK_ASYNC_REMOVERS: readonly [
  HookInstallAgent,
  () => Promise<AgentHookInstallStatus>
][] = [['grok', () => grokHookService.removeAsync()]]

export const MANAGED_AGENT_HOOK_STATUS_READERS = [
  ...providersBeforeCommandCodeAndGrok,
  grok,
  commandCode,
  ...providersAfterCommandCodeAndGrok
].map<readonly [HookInstallAgent, HookStatusService['getStatus']]>(([agent, service]) => [
  agent,
  () => service.getStatus()
])
