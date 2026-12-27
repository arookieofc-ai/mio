import { publishedLegacyChatPermissionMode } from '../../../../shared/agent-launch/permissions/agent-chat-permission-mode'
import { isArtifactSharingEnabled } from '../../../../shared/artifacts/artifact-sharing-gate'
import { isAgentSkillSharingEnabled } from '../../../../shared/skills/sharing/agent-skill-sharing-gate'
import { TASK_PROVIDERS } from '../../../../shared/work-items/task-providers'
import { normalizeSourceControlGroupOrder } from '../../../../shared/source-control/listing/source-control-group-order'
import { getHostDisplayLabelOverrides } from '../../../../shared/execution-host/host-setting-overrides'
import { getSettingsFocusedExecutionHostId } from '../../../../shared/execution-host/execution-host'
import { getDefaultWorkspaceCleanupRules } from '../../../../shared/workspace-cleanup/workspace-cleanup-policy'
import { nativeChatQueueFollowUps } from '../../../../shared/native-chat/input/composer/native-chat-follow-up-behavior'
import {
  nativeChatShowsCiResultLines,
  nativeChatShowsTurnDiffSummary
} from '../../../../shared/native-chat/settings/native-chat-appearance-settings'
import { normalizeDesktopTerminalScrollbackRows } from '../../../../shared/terminal/replay/terminal-scrollback-policy'
import { TERMINAL_DEFAULT_WORD_SEPARATOR } from '../../../../shared/terminal/input/terminal-word-separator'
import { normalizePRAutoRefreshCadence } from '../../../../shared/source-control/hosted-review/review-refresh-policy'
import { composeAgentLaunchProfile } from '../../../../shared/agent-launch/choices/tui-agent-launch-defaults'
import type {
  RuntimeClientSettings,
  RuntimeHostDisplayLabelOverrides
} from './runtime-client-settings-shape'
import { normalizeNewTabMenuLayout } from '../../../../shared/new-tab-menu/new-tab-menu-layout'
import { hostNativeChatDefaults } from '../../../../shared/native-chat/settings/native-chat-providers'
import { getDefaultNotificationSettings } from '../../../../shared/notifications/notification-settings-defaults'
import type { NotificationSettings } from '../../../../shared/notifications/notification-settings-types'
import { projectSourceControlLaunchRecipes } from './runtime-client-source-control-ai-projection'
import { projectHostOwnedSettings } from '../../../../shared/settings/host-owned-settings'
import { agentCliUpdatePreferences } from '../../../../shared/updater/agent-cli-update-mode'
import type { RuntimeSharingServicePresence } from './runtime-client-settings'
import type { SettingsStore } from './runtime-client-settings-hook-reconcile'

export function projectRuntimeClientSettings(
  settings: ReturnType<SettingsStore['getSettings']>,
  sharingServices: RuntimeSharingServicePresence | undefined,
  isHeadless: boolean
): RuntimeClientSettings {
  // Older clients read permission from composed argument text, before a stored choice existed.
  const launchProfile = composeAgentLaunchProfile(settings, process.platform)
  return {
    ...projectHostOwnedSettings(settings),
    ...agentCliUpdatePreferences(settings),
    defaultTuiAgent: settings.defaultTuiAgent ?? null,
    newWorkspaceSetupOnly: false,
    disabledTuiAgents: settings.disabledTuiAgents ?? [],
    agentCmdOverrides: settings.agentCmdOverrides ?? {},
    agentDefaultArgs: launchProfile.agentDefaultArgs,
    agentDefaultEnv: launchProfile.agentDefaultEnv,
    agentStatusHooksEnabled: settings.agentStatusHooksEnabled !== false,
    keepComputerAwakeWhileAgentsRun: settings.keepComputerAwakeWhileAgentsRun === true,
    claudeSubagentNavigationEnabled: settings.claudeSubagentNavigationEnabled !== false,
    // Mobile honors this Copy option; absence from older hosts means on (#19770).
    terminalCopyTrimsGutter: settings.terminalCopyTrimsGutter !== false,
    // Phones size their terminal scrollback and word selection the way this desktop's terminals do.
    terminalScrollbackRows: normalizeDesktopTerminalScrollbackRows(settings.terminalScrollbackRows),
    terminalWordSeparator: settings.terminalWordSeparator ?? TERMINAL_DEFAULT_WORD_SEPARATOR,
    defaultTaskSource: settings.defaultTaskSource ?? 'github',
    defaultTaskViewPreset: settings.defaultTaskViewPreset ?? 'issues',
    visibleTaskProviders: settings.visibleTaskProviders ?? [...TASK_PROVIDERS],
    defaultRepoSelection: settings.defaultRepoSelection ?? null,
    // Persisted settings can violate the paired client's string-array contract.
    defaultLinearTeamSelection: Array.isArray(settings.defaultLinearTeamSelection)
      ? settings.defaultLinearTeamSelection.filter((id): id is string => typeof id === 'string')
      : null,
    githubProjects: settings.githubProjects,
    experimentalNewWorktreeCardStyle: settings.experimentalNewWorktreeCardStyle === true,
    worktreeCardDetailsRow: settings.worktreeCardDetailsRow !== false,
    compactWorktreeCards: settings.compactWorktreeCards === true,
    minimaxGroupId: settings.minimaxGroupId ?? '',
    minimaxUsageModels: settings.minimaxUsageModels ?? 'general',
    minimaxEndpoint: settings.minimaxEndpoint ?? 'overseas',
    zcodePlanSite: settings.zcodePlanSite ?? 'zai',
    prBotAuthorOverrides: settings.prBotAuthorOverrides ?? [],
    // Paired clients order their Source Control lists the way this desktop does.
    sourceControlGroupOrder: normalizeSourceControlGroupOrder(settings.sourceControlGroupOrder),
    sourceControlCompareAgainstUpstream: settings.sourceControlCompareAgainstUpstream === true,
    prAutoRefresh: normalizePRAutoRefreshCadence(settings.prAutoRefresh),
    diffShowWhitespace: settings.diffShowWhitespace === true,
    // Paired clients render the same + menu customization they can edit.
    newTabMenuLayout: normalizeNewTabMenuLayout(settings.newTabMenuLayout),
    floatingTerminalNewTabMenuLayout: normalizeNewTabMenuLayout(
      settings.floatingTerminalNewTabMenuLayout
    ),
    // Omitted without a service: clients treat absence as "ask the host", which names the real cause.
    ...(sharingServices?.artifacts() === false
      ? {}
      : { artifactSharingEnabled: isArtifactSharingEnabled(settings) }),
    worktreeVisibilityDefaults: settings.worktreeVisibilityDefaults ?? { external: 'hide' },
    workspaceCleanupPolicy: settings.workspaceCleanupPolicy ?? getDefaultWorkspaceCleanupRules(),
    ...(sharingServices?.skills() === false
      ? {}
      : { agentSkillSharingEnabled: isAgentSkillSharingEnabled(settings) }),
    machineName: settings.machineName ?? '',
    // A paired browser dictates through this host, which refuses unless these allow it.
    voice: {
      enabled: settings.voice?.enabled === true,
      sttModel: settings.voice?.sttModel ?? ''
    },
    nativeChatPermissionMode: publishedLegacyChatPermissionMode(settings),
    // Mirror the host preference; delivery still depends on queue capability.
    nativeChatQueueFollowUps: nativeChatQueueFollowUps(settings),
    // Phones use the host's changed-files card preference in native chat.
    nativeChatTurnDiffSummary: nativeChatShowsTurnDiffSummary(
      'nativeChatTurnDiffSummary' in settings
        ? { nativeChatTurnDiffSummary: settings.nativeChatTurnDiffSummary }
        : undefined
    ),
    // Resolved, so a phone can tell a reported value from an older host's absence.
    nativeChatCiResultLines: nativeChatShowsCiResultLines(settings),
    hostNotifications: projectHostNotificationSettings(settings.notifications),
    trackerAccountHost: getSettingsFocusedExecutionHostId(settings),
    // Why projected: a paired client's AI buttons start these actions' agents, and must honour
    // the agent saved for each one as the desktop does. Absent on older hosts.
    sourceControlAi: projectSourceControlLaunchRecipes(settings),
    nativeChatDefaults: hostNativeChatDefaults(settings, isHeadless),
    hostSettingOverrides: Object.fromEntries(
      [
        ...getHostDisplayLabelOverrides({ hostSettingOverrides: settings.hostSettingOverrides })
      ].map(([hostId, displayLabel]) => [hostId, { displayLabel }])
    ) satisfies RuntimeHostDisplayLabelOverrides
  }
}

function projectHostNotificationSettings(
  settings: NotificationSettings = getDefaultNotificationSettings()
): RuntimeClientSettings['hostNotifications'] {
  const { enabled, agentTaskComplete, agentNeedsInput, terminalBell } = settings
  return { enabled, agentTaskComplete, agentNeedsInput, terminalBell }
}
