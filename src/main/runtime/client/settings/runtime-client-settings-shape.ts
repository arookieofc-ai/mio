// What a paired client reads and may write of this host's settings.

import type { GlobalSettings } from '../../../../shared/settings/global-settings-types'
import type { HostOwnedSettings } from '../../../../shared/settings/host-owned-settings'
import type { HostOwnedIntegration } from '../../../../shared/settings/host-owned-integrations'
import type { VoiceSettings } from '../../../../shared/speech/speech-types'
import type { ExecutionHostId } from '../../../../shared/execution-host/execution-host'
import type { WorkspaceCleanupRules } from '../../../../shared/workspace-cleanup/workspace-cleanup-policy'
import type { SourceControlAiActionDefaults } from '../../../../shared/source-control/ai/recipes/source-control-ai-actions'
import { getDefaultNotificationSettings } from '../../../../shared/notifications/notification-settings-defaults'
import type {
  HostNotificationSettings,
  NotificationSettings
} from '../../../../shared/notifications/notification-settings-types'
import type { NativeChatDefaultSettings } from '../../../../shared/agent-launch/choices/structured-native-chat-launch-route'

type RuntimeClientReadWriteSettingKey =
  | 'agentCliUpdateMode'
  | 'checkAgentCliUpdates'
  | 'defaultTuiAgent'
  | 'disabledTuiAgents'
  | 'agentDefaultArgs'
  | 'agentDefaultEnv'
  | 'agentStatusHooksEnabled'
  | 'claudeSubagentNavigationEnabled'
  | 'defaultTaskSource'
  | 'defaultTaskViewPreset'
  | 'visibleTaskProviders'
  | 'defaultRepoSelection'
  | 'defaultLinearTeamSelection'
  | 'githubProjects'
  | 'experimentalNewWorktreeCardStyle'
  | 'worktreeCardDetailsRow'
  | 'compactWorktreeCards'
  | 'minimaxGroupId'
  | 'minimaxUsageModels'
  | 'minimaxEndpoint'
  | 'computerAwakeMode'
  | 'keepComputerAwakeWhileAgentsRun'
  | 'zcodePlanSite'
  | 'prBotAuthorOverrides'
  | 'worktreeVisibilityDefaults'
  | 'machineName'
  | 'nativeChatPermissionMode'
  | 'nativeChatQueueFollowUps'
  | 'nativeChatCiResultLines'
  | 'prAutoRefresh'
  | 'newTabMenuLayout'
  | 'floatingTerminalNewTabMenuLayout'

export type RuntimeClientSettings = Pick<
  GlobalSettings,
  | RuntimeClientReadWriteSettingKey
  | 'agentCliAutoUpdateDefault'
  | 'newWorkspaceSetupOnly'
  | 'agentCmdOverrides'
  | 'terminalCopyTrimsGutter'
  | 'terminalScrollbackRows'
  | 'terminalWordSeparator'
  | 'artifactSharingEnabled'
  | 'agentSkillSharingEnabled'
  | 'sourceControlGroupOrder'
  | 'sourceControlCompareAgainstUpstream'
  | 'diffShowWhitespace'
> & {
  /** Always set; older hosts omit it, so clients must not write it to them (settings.update is strict). */
  workspaceCleanupPolicy: WorkspaceCleanupRules
  hostSettingOverrides: RuntimeHostDisplayLabelOverrides
  sourceControlAi: RuntimeClientSourceControlAi
  /** This host's Chat or CLI choice for new agents; null on a headless host nobody set one on. Absent on older hosts. */
  nativeChatDefaults: NativeChatDefaultSettings | null
  /** The host's changed-files card setting, defaulting on for older saved settings. */
  nativeChatTurnDiffSummary: boolean
  /** Models directory and microphone stay host-private. */
  voice: Pick<VoiceSettings, 'enabled' | 'sttModel'>
  /** Not `notifications`: older paired browsers merge that key over their own switches. */
  hostNotifications: HostNotificationSettings
  /** Where a phone's Linear account setup goes (the "New projects open on" host); the phone reads it once
   *  when setup starts so a later change cannot move the key. Absent on older hosts. */
  trackerAccountHost: ExecutionHostId
  hostSettingWrites?: readonly HostOwnedIntegration[]
} & HostOwnedSettings

/** The Source Control AI switch and saved per-action launch recipes (agent, prompt template, agent args), already migrated. */
export type RuntimeClientSourceControlAi = {
  /** Absent on older hosts, which read as on. */
  enabled: boolean
  actions: SourceControlAiActionDefaults
}

/** Safe paired projection: host labels only; filesystem defaults stay host-private. */
export type RuntimeHostDisplayLabelOverrides = Partial<
  Record<ExecutionHostId, { displayLabel: string }>
>

export type RuntimeClientSettingsUpdate = Pick<
  Partial<GlobalSettings>,
  | RuntimeClientReadWriteSettingKey
  | 'botsEnabled'
  | 'nativeChatResumeWorkOnRestart'
  | 'nativeChatAutoName'
  | 'antigravityChatNaming'
  | 'workspaceCleanupPolicy'
> & { hostNotifications?: Partial<HostNotificationSettings> } & Partial<HostOwnedSettings>

export function projectHostNotificationSettings(
  settings: NotificationSettings = getDefaultNotificationSettings()
): RuntimeClientSettings['hostNotifications'] {
  const { enabled, agentTaskComplete, agentNeedsInput, terminalBell } = settings
  return { enabled, agentTaskComplete, agentNeedsInput, terminalBell }
}
