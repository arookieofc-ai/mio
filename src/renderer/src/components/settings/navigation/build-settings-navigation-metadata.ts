import {
  getRuntimeEnvironmentsSearchEntry,
  getWebRuntimeEnvironmentsSearchEntry
} from '@/components/settings/runtime-environments/catalog/runtime-environments-search'
import { getTerminalPaneSearchEntries } from '@/components/settings/terminal/terminal-search'
import type { Translate } from '@/i18n/use-translate'
import type { SettingsNavSection } from '@/components/settings/navigation/settings-navigation-types'
import type { ProjectGroupingModel } from '../../../../../shared/sidebar-list/sections/project-section-grouping'
import type { Repo } from '../../../../../shared/repository/repo-types'
import type { Bot } from '../../../../../shared/bot-types'
import type { ProjectGroupSettingsEntry } from '../repository/hooks/use-supported-group-hook-settings'
import {
  buildCapabilitySettingsSections,
  buildSetupSettingsSections
} from './settings-navigation-capability-sections'
import { buildInterfaceSettingsSections } from './settings-navigation-interface-sections'
import {
  buildBotSettingsSections,
  buildBotsPageSettingsSections
} from './settings-navigation-bots-sections'
import {
  buildProjectSettingsSections,
  buildRemoteSettingsSections
} from './settings-navigation-remote-sections'
import { buildWorkflowSettingsSections } from './settings-navigation-workflow-sections'
import type { SettingsNavigationBuildOptions } from './settings-navigation-build-options'

// Share Settings/Cmd+J visibility without Settings pane UI imports; an architecture test enforces this boundary.

export function buildSettingsNavigationMetadata(
  {
    isMac,
    isWindows,
    isLocalWindowsHost = isWindows,
    isWindowsTerminalHost = isWindows,
    isWebClient,
    botsEnabled = true,
    hostQueuesMessages = false,
    typedChatPermissions = false,
    showPromptHistory = true,
    managedBrowserCreationEnabled = !isWebClient,
    mobileEmulatorCreationEnabled = !isWebClient,
    showWorkspaceCardLayout = true,
    floatingWorkspaceInSettings = false,
    floatingWorkspaceShortcutsActive = false,
    isDev = import.meta.env.DEV,
    showAgentDashboardExperiment = false,
    showTerminalAttentionExperiment = false,
    isLinearConnected = false,
    mcpServersAvailable = false,
    showSettingsFile = false,
    repos,
    bots = [],
    projectGroups,
    projectGrouping
  }: {
    isMac: boolean
    isWindows: boolean
    isLocalWindowsHost?: boolean
    isWindowsTerminalHost?: boolean
    isWebClient: boolean
    botsEnabled?: boolean
    hostQueuesMessages?: boolean
    typedChatPermissions?: boolean
    showPromptHistory?: boolean
    managedBrowserCreationEnabled?: boolean
    mobileEmulatorCreationEnabled?: boolean
    showWorkspaceCardLayout?: boolean
    floatingWorkspaceInSettings?: boolean
    floatingWorkspaceShortcutsActive?: boolean
    isDev?: boolean
    showAgentDashboardExperiment?: boolean
    showTerminalAttentionExperiment?: boolean
    isLinearConnected?: boolean
    mcpServersAvailable?: boolean
    showSettingsFile?: boolean
    projectGroups?: readonly ProjectGroupSettingsEntry[]
    repos: readonly Repo[]
    bots?: readonly Bot[]
    projectGrouping?: ProjectGroupingModel
  },
  t?: Translate
): SettingsNavSection[] {
  const terminalPaneSearchEntries = getTerminalPaneSearchEntries(
    {
      isWindows,
      isWindowsTerminalHost,
      isMac
    },
    t
  )
  const runtimeEnvironmentsSearchEntry = isWebClient
    ? getWebRuntimeEnvironmentsSearchEntry()
    : getRuntimeEnvironmentsSearchEntry()
  const reposById = new Map<string, Repo>()
  for (const repo of repos) {
    if (!reposById.has(repo.id)) {
      reposById.set(repo.id, repo)
    }
  }
  const options: SettingsNavigationBuildOptions = {
    isMac,
    isWindows,
    isLocalWindowsHost,
    isWindowsTerminalHost,
    isWebClient,
    botsEnabled,
    hostQueuesMessages,
    typedChatPermissions,
    showPromptHistory,
    managedBrowserCreationEnabled,
    mobileEmulatorCreationEnabled,
    showWorkspaceCardLayout,
    floatingWorkspaceInSettings,
    floatingWorkspaceShortcutsActive,
    isDev,
    optInOnlyExperiments: {
      agentDashboard: showAgentDashboardExperiment,
      terminalAttention: showTerminalAttentionExperiment
    },
    isLinearConnected,
    mcpServersAvailable,
    showSettingsFile,
    repos,
    bots,
    projectGroups,
    projectGrouping
  }

  // Match SETTINGS_NAV_GROUPS order so Settings and Cmd+J keep siblings together.
  return [
    ...buildCapabilitySettingsSections(options, t),
    ...buildSetupSettingsSections(options, t),
    ...buildBotsPageSettingsSections(options),
    ...buildWorkflowSettingsSections(options, terminalPaneSearchEntries, t),
    ...buildInterfaceSettingsSections(options, t),
    ...buildRemoteSettingsSections(options, runtimeEnvironmentsSearchEntry, t),
    // Directly above Projects, as bots sit above the projects in the sidebar.
    ...buildBotSettingsSections(options),
    ...buildProjectSettingsSections(options, reposById, t)
  ]
}
