import { shallow } from 'zustand/shallow'
import { isSettingsFileActive } from '../../../../../shared/settings/settings-file/settings-file-types'
import { useAppStoreWithHostStatuses } from '@/store/slices/runtime-status/views/use-runtime-status-view'
import { useSupportedGroupHookSettings } from '../repository/hooks/use-supported-group-hook-settings'
import { useMemo } from 'react'
import { isMacUserAgent, isWindowsUserAgent } from '@/app-shell/platform/user-agent-platform'
import { useLinearProviderConnected } from '@/lib/work-items/linear/useLinearProviderConnected'
import { getClientCreationActionPolicy } from '@/lib/workspace/creation/surface-policy/client-creation-action-policy'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import {
  isWindowsTerminalCapabilityHost,
  useWindowsTerminalCapabilities
} from '@/runtime/hosts/capabilities/windows-terminal-capabilities'
import { defaultScopeHost } from '@/runtime/hosts/selection/default-creation-host'
import { useAppStore } from '@/store/index'
import { selectDrawsNewWorktreeCards } from '@/store/appearance/worktree-card-style'
import { useProjectHostSetupProjection } from '@/store/projects/use-project-host-setup-projection'
import {
  useChatSettingsOwnPermissions,
  useStructuredAgentSessionHostQueuesMessages
} from '@/runtime/native-chat/host-capabilities/structured-agent-session-host-capability'
import { useBots, useBotsEnabled } from '@/lib/bot-catalog'
import { useWindowsTerminalCapabilityOwnerKey } from '../../../runtime/hosts/capabilities/useWindowsTerminalCapabilityOwnerKey'
import { useUiLanguageRevision } from '@/i18n/use-ui-language-revision'
import { needsPromptHistory } from '@/components/native-chat/prompt-history/prompt-history-offer'
import { useMcpServersAvailable } from './use-mcp-servers-available'
import {
  getOptInOnlyExperimentVisibility,
  type OptInOnlyExperimentVisibility
} from '../advanced/experimental-search'
import {
  areFloatingWorkspaceShortcutsActive,
  isFloatingWorkspaceInSettings
} from '../../../../../shared/settings/floating-workspace-cohort'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { useTranslate } from '@/i18n/use-translate'
import type { SettingsNavSection } from '@/components/settings/navigation/settings-navigation-types'
import { buildSettingsNavigationMetadata } from './build-settings-navigation-metadata'

export { buildSettingsNavigationMetadata } from './build-settings-navigation-metadata'

const NO_SETTINGS_NAV_SECTIONS: SettingsNavSection[] = []

/** `pickedHost`: Settings' own host picker, which can show MCP servers on a host the default isn't.
 *  `optInOnlyExperimentRows`: the Settings page's per-visit rows; elsewhere the live settings decide. */
export function useSettingsNavigationMetadata(
  pickedHost?: RuntimeClientTarget,
  enabled = true,
  optInOnlyExperimentRows?: OptInOnlyExperimentVisibility
): SettingsNavSection[] {
  const t = useTranslate()
  // The locale subscription must also invalidate the memo or labels retain the previous language.
  const languageRevision = useUiLanguageRevision()
  const projectGroups = useSupportedGroupHookSettings()
  const repos = useAppStore((state) => state.repos)
  const botsEnabled = useBotsEnabled()
  const bots = useBots(botsEnabled)
  const projectHostSetupProjection = useProjectHostSetupProjection()
  const settings = useAppStore((state) => state.settings)
  const optInOnlyExperiments = optInOnlyExperimentRows ?? getOptInOnlyExperimentVisibility(settings)
  const [managedBrowserCreationEnabled, mobileEmulatorCreationEnabled] =
    useAppStoreWithHostStatuses((state, statuses) => {
      const policy = getClientCreationActionPolicy(state, state.activeWorktreeId, statuses)
      return [
        policy['managed-browser'].state === 'enabled',
        policy['mobile-emulator'].state === 'enabled'
      ] as const
    }, shallow)
  const showWorkspaceCardLayout = !useAppStore(selectDrawsNewWorktreeCards)
  // Only a desktop whose profile already uses settings.json has this row to show.
  const showSettingsFile = isSettingsFileActive(settings?.settingsFileState)
  const floatingWorkspaceInSettings = isFloatingWorkspaceInSettings(settings)
  const floatingWorkspaceShortcutsActive = areFloatingWorkspaceShortcutsActive(settings)
  const typedChatPermissions = useChatSettingsOwnPermissions()
  const showPromptHistory = needsPromptHistory(settings)
  const hostQueuesMessages = useStructuredAgentSessionHostQueuesMessages({ kind: 'local' })
  const isMac = isMacUserAgent()
  const isWindows = isWindowsUserAgent()
  const isWebClient = isWebClientLocation()
  const isLinearConnected = useLinearProviderConnected()
  const windowsTerminalCapabilityOwnerKey = useWindowsTerminalCapabilityOwnerKey(
    settings?.activeRuntimeEnvironmentId
  )
  // Why: navigation is shared with the palette, which has no host picker.
  const runtimeTarget = defaultScopeHost(settings)
  const mcpServersAvailable = useMcpServersAvailable(
    isWebClient ? { kind: 'local' } : runtimeTarget,
    isWebClient ? undefined : pickedHost
  )
  const capabilityLoadTarget = isWebClient ? { kind: 'local' as const } : runtimeTarget
  const windowsTerminalCapabilities = useWindowsTerminalCapabilities(
    isWindows || isWebClient || runtimeTarget.kind === 'environment',
    false,
    windowsTerminalCapabilityOwnerKey,
    capabilityLoadTarget
  )
  const isLocalWindowsHost = isWindowsTerminalCapabilityHost({
    isWindowsRenderer: isWindows,
    isWebClient,
    target: { kind: 'local' },
    hostPlatform:
      isWebClient || runtimeTarget.kind === 'local'
        ? windowsTerminalCapabilities.hostPlatform
        : null
  })
  const isWindowsTerminalHost = isWindowsTerminalCapabilityHost({
    isWindowsRenderer: isWindows,
    isWebClient,
    target: runtimeTarget,
    hostPlatform: windowsTerminalCapabilities.hostPlatform
  })

  return useMemo(
    () =>
      enabled
        ? buildSettingsNavigationMetadata(
            {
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
              isDev: import.meta.env.DEV,
              showAgentDashboardExperiment: optInOnlyExperiments.agentDashboard,
              showTerminalAttentionExperiment: optInOnlyExperiments.terminalAttention,
              isLinearConnected,
              mcpServersAvailable,
              showSettingsFile,
              repos,
              bots,
              projectGroups,
              projectGrouping: {
                projects: projectHostSetupProjection.projects,
                projectHostSetups: projectHostSetupProjection.setups
              }
            },
            t
          )
        : NO_SETTINGS_NAV_SECTIONS,
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- translate() inside buildSettingsNavigationMetadata reads the UI language and catalogs implicitly.
    [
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
      optInOnlyExperiments.agentDashboard,
      optInOnlyExperiments.terminalAttention,
      isLinearConnected,
      mcpServersAvailable,
      showSettingsFile,
      repos,
      bots,
      projectGroups,
      projectHostSetupProjection,
      languageRevision,
      t,
      enabled
    ]
  )
}
