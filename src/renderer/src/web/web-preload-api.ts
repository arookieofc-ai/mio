import type { PreloadApi } from '../../../shared/desktop-api/api-types'
import type { CodexConfigSyncStatus } from '../../../shared/agent-accounts/codex/codex-config-sync-types'
import type { MemorySnapshot } from '../../../shared/diagnostics/process-stats-types'
import { createWebE2EApi } from './preload-api/app/web-e2e-api'
import {
  createClaudeAccountsApi,
  createCodexAccountsApi,
  createCursorAccountsApi,
  createGrokAccountsApi,
  createZcodePlanCredentialsApi,
  createOpenCodeGoCredentialsApi,
  createMiniMaxCredentialsApi
} from './preload-api/agents/web-agent-accounts-api'
import { createWebAgentStatusApi } from './preload-api/agents/web-agent-status-api'
import { createWebAiVaultApi } from './preload-api/agents/web-ai-vault-api'
import { createRuntimeUsageProviderApi } from '../runtime/usage-analytics/runtime-usage-provider-api'
import { createWebAppApi } from './preload-api/app/web-app-api'
import { createBrowserApi } from './preload-api/browser/web-browser-api'
import { createCliApi } from './preload-api/host-capabilities/web-cli-api'
import { createWebDiagnosticsApi } from './preload-api/diagnostics/web-diagnostics-api'
import { withFallback } from './preload-api/web-fallback-api'
import { createFileApi } from './preload-api/filesystem/web-filesystem-api'
import { createWebFolderWorkspacesApi } from './preload-api/web-folder-workspaces-api'
import { createGitApi } from './preload-api/git/web-git-api'
import { createWebGithubCacheApi } from './preload-api/github/web-github-cache-api'
import { createGitHubApi } from './preload-api/github/web-github-api'
import { createGitLabApi } from './preload-api/gitlab/web-gitlab-api'
import {
  createComputerUsePermissionsApi,
  createDeveloperPermissionsApi,
  createPreflightApi,
  createSkillsApi
} from './preload-api/host-capabilities/web-host-capability-api'
import { createWebKeybindingsApi } from './preload-api/keybindings/web-keybindings-api'
import { createMacosTccPromptsApi } from './preload-api/host-capabilities/web-macos-tcc-api'
import { createEmptyMemorySnapshot } from './preload-api/diagnostics/web-memory-api'
import { createWebMobileApi } from './preload-api/host-capabilities/web-mobile-api'
import { createWebNativeChatApi } from './preload-api/agents/web-native-chat-api'
import { createNotificationsApi } from './preload-api/app/web-notifications-api'
import { createWebOnboardingApi } from './preload-api/app/web-onboarding-api'
import { createWebMioProfilesApi } from './preload-api/app/web-mio-profiles-api'
import { createWebPlatformApi } from './preload-api/host-capabilities/web-platform-api'
import { createWebPluginsApi } from './preload-api/host-capabilities/web-plugins-api'
import { createRateLimitsApi } from './preload-api/agents/web-rate-limits-api'
import { createReposApi } from './preload-api/workspaces/web-repositories-api'
import { createWebProjectGroupsApi } from './preload-api/web-project-groups-api'
import { createWebProjectsApi } from './preload-api/web-projects-api'
import { createHooksApi, createRuntimeNamespaceApi } from './preload-api/web-review-api'
import { createWebJiraApi } from './preload-api/jira/web-jira-api'
import { callRuntimeResult } from './runtime/client/web-runtime-calls'
import { createWebRuntimeApi } from './preload-api/runtime/web-runtime-api'
import { createRuntimeEnvironmentsApi } from './preload-api/runtime/web-runtime-environments-api'
import { webRuntimeState } from './runtime/client/web-runtime-session'
import { createWebSettingsApi } from './preload-api/preferences/web-settings-api'
import { createWebAgentCliAutoUpdateApi } from './preload-api/preferences/web-agent-cli-auto-update-api'
import { createShellApi } from './preload-api/browser/web-shell-api'
import { createWebStarNagApi } from './preload-api/app/web-star-nag-api'
import { createWebTelemetryApi } from './preload-api/diagnostics/web-telemetry-api'
import { createPtyApi, createSshApi } from './preload-api/host-capabilities/web-terminal-api'
import { createWebUiApi } from './preload-api/preferences/web-ui-api'
import { createTauriNativeNotificationsApi } from './tauri-native-notifications-api'
import { createTauriNativeUpdaterApi } from './tauri-native-updater-api'
import { createUpdaterApi } from './preload-api/app/web-updater-api'
import {
  createWebDocPreviewApi,
  createWebWorkspaceSpaceApi
} from './preload-api/web-doc-preview-and-space-api'
import { createWebSparsePresetsApi } from './preload-api/web-sparse-presets-api'
import { createWebWorkspacePortsApi } from './preload-api/host-capabilities/web-workspace-ports-api'
import { createWebLinkPreviewApi } from './preload-api/browser/web-link-preview-api'
import { createTauriWslMoveApi } from './preload-api/wsl/tauri-wsl-move-api'
import { createWorkspaceCleanupApi } from './preload-api/workspaces/web-workspace-cleanup-api'
import { createWebWorkspaceSessionApi } from './preload-api/workspaces/web-workspace-session-api'
import { createWorktreesApi } from './preload-api/workspaces/web-worktrees-api'
import { createWebNotebookApi } from './preload-api/desktop-bridges/web-notebook-api'
import {
  createWebAppIconApi,
  createWebExportApi
} from './preload-api/desktop-bridges/web-export-and-icon-api'
import {
  createWebDashboardApi,
  createWebTerminalPreviewApi
} from './preload-api/desktop-bridges/web-dashboard-and-preview-api'
import {
  createWebBotChangesApi,
  createWebGoogleSetupApi,
  createWebSlackHandOffApi
} from './preload-api/desktop-bridges/web-bot-setup-bridges'
import {
  createWebAutomationsApi,
  createWebBitbucketApi,
  createWebBrowserPasswordsApi,
  createWebEphemeralVmApi,
  createWebFeedbackApi,
  createWebLocalhostWorktreeLabelsApi,
  createWebMioUninstallApi,
  createWebPetApi,
  createWebWslDriveProjectApi
} from './preload-api/desktop-bridges/web-host-surface-bridges'
import { readStoredWebRuntimeEnvironment } from './pairing/web-runtime-environment'
import { createTauriNativePreloadApi } from './tauri-native-bridge'

export function installWebPreloadApi(): void {
  webRuntimeState.activeEnvironment = readStoredWebRuntimeEnvironment()
  const webWindow = window as unknown as { __MIO_WEB_CLIENT__?: boolean }
  webWindow.__MIO_WEB_CLIENT__ = true
  window.api = withFallback(createWebPreloadApi(), []) as PreloadApi
}

function createWebPreloadApi(): Omit<Partial<PreloadApi>, 'settings'> & {
  settings: Partial<PreloadApi['settings']>
} {
  type WebPreloadApiResult = Omit<Partial<PreloadApi>, 'settings'> & {
    settings: Partial<PreloadApi['settings']>
  }
  const baseApi: WebPreloadApiResult = {
    ...createWebAppApi(),
    ...createWebStarNagApi(),
    ...createWebPlatformApi(),
    ...createWebWorkspacePortsApi(),
    localhostWorktreeLabels: createWebLocalhostWorktreeLabelsApi(),
    linkPreview: createWebLinkPreviewApi(),
    docPreview: createWebDocPreviewApi(),
    workspaceSpace: createWebWorkspaceSpaceApi(),
    sparsePresets: createWebSparsePresetsApi(),
    ...createWebMioProfilesApi(),
    ...createWebE2EApi(),
    ...createWebSettingsApi(),
    keybindings: createWebKeybindingsApi(),
    ui: createWebUiApi(),
    plugins: createWebPluginsApi(),
    ...createWebDiagnosticsApi(),
    feedback: createWebFeedbackApi(),
    export: createWebExportApi(),
    notebook: createWebNotebookApi(),
    appIcon: createWebAppIconApi(),
    mioUninstall: createWebMioUninstallApi(),
    dashboard: createWebDashboardApi(),
    terminalPreview: createWebTerminalPreviewApi(),
    botChanges: createWebBotChangesApi(),
    googleSetup: createWebGoogleSetupApi(),
    slackHandOff: createWebSlackHandOffApi(),
    wslDriveProject: createWebWslDriveProjectApi(),
    ephemeralVm: createWebEphemeralVmApi(),
    browserPasswords: createWebBrowserPasswordsApi(),
    pet: createWebPetApi(),
    automations: createWebAutomationsApi(),
    // Optional desktop capabilities must exist as explicit `undefined` keys so `withFallback` does not synthesize truthy Proxies.
    avatarGeneration: undefined,
    plainSsh: undefined,
    legacyRelayBridge: undefined,
    backgroundWorker: undefined,
    ...createWebWorkspaceSessionApi(),
    ...createWebOnboardingApi(),
    ...createWebGithubCacheApi(),
    runtime: createWebRuntimeApi(),
    nativeChat: createWebNativeChatApi(),
    ...createWebAgentCliAutoUpdateApi(),
    runtimeEnvironments: createRuntimeEnvironmentsApi(),
    repos: createReposApi(),
    projects: createWebProjectsApi(),
    projectGroups: createWebProjectGroupsApi(),
    folderWorkspaces: createWebFolderWorkspacesApi(),
    worktrees: createWorktreesApi(),
    workspaceCleanup: createWorkspaceCleanupApi(),
    fs: createFileApi(),
    git: createGitApi(),
    browser: createBrowserApi(),
    gh: createGitHubApi(),
    gl: createGitLabApi(),
    bitbucket: createWebBitbucketApi(),
    hostedReview: createRuntimeNamespaceApi('hostedReview'),
    linear: createRuntimeNamespaceApi('linear'),
    jira: createWebJiraApi(),
    hooks: createHooksApi(),
    memory: {
      getSnapshot: () =>
        callRuntimeResult<MemorySnapshot>('diagnostics.memory').catch(() =>
          createEmptyMemorySnapshot()
        ),
      // Only a desktop host can measure this process's heap or notice its hidden pages.
      getAppMemoryTotal: () => Promise.resolve(null),
      readPerfNoticeSignals: () => Promise.resolve(null),
      countHiddenBrowserPages: () => Promise.resolve(0),
      // Browser pages have no native-window veto; document visibility owns admission.
      resourceWindowVisible: () => Promise.resolve(true),
      onResourceWindowVisibility: () => () => {}
    },
    aiVault: createWebAiVaultApi(),
    claudeUsage: createRuntimeUsageProviderApi(callRuntimeResult, 'claudeUsage'),
    codexUsage: createRuntimeUsageProviderApi(callRuntimeResult, 'codexUsage'),
    openCodeUsage: createRuntimeUsageProviderApi(callRuntimeResult, 'openCodeUsage'),
    museUsage: createRuntimeUsageProviderApi(callRuntimeResult, 'museUsage'),
    preflight: createPreflightApi(),
    notifications: createTauriNativeNotificationsApi() ?? createNotificationsApi(),
    rateLimits: createRateLimitsApi(),
    opencodeGoCredentials: createOpenCodeGoCredentialsApi(),
    minimaxCredentials: createMiniMaxCredentialsApi(),
    zcodePlanCredentials: createZcodePlanCredentialsApi(),
    grokAccounts: createGrokAccountsApi(),
    cursorAccounts: createCursorAccountsApi(),
    codexAccounts: createCodexAccountsApi(),
    claudeAccounts: createClaudeAccountsApi(),
    cli: createCliApi(),
    macosTccPrompts: createMacosTccPromptsApi(),
    codexConfigSync: {
      status: () =>
        callRuntimeResult<CodexConfigSyncStatus>('codexConfigSync.status').catch(
          () => ({ state: 'synced', reason: null, systemConfigPath: '' }) as const
        )
    },
    developerPermissions: createDeveloperPermissionsApi(),
    computerUsePermissions: createComputerUsePermissionsApi(),
    updater: createTauriNativeUpdaterApi() ?? createUpdaterApi(),
    shell: createShellApi(),
    skills: createSkillsApi(),
    pty: createPtyApi(),
    ssh: createSshApi(),
    wsl: {
      isAvailable: () => callRuntimeResult<boolean>('host.wsl.isAvailable').catch(() => false),
      listDistros: () => callRuntimeResult<string[]>('host.wsl.listDistros').catch(() => []),
      confirmUnregisteredDistro: (distro) =>
        callRuntimeResult<boolean>('host.wsl.confirmUnregisteredDistro', { distro }, 5_000).catch(
          () => false
        ),
      // A web client picks no local Windows folders.
      resolveMappedDrivePath: () => Promise.resolve(null)
    },
    // Desktop-only: a web client never owns a WSL move's desktop stores.
    wslMove: createTauriWslMoveApi() ?? {
      listPendingRendererRewrites: () => Promise.resolve([]),
      recordStoreRewritten: () => Promise.resolve({ recorded: false, reason: 'gated-off' }),
      preview: () => Promise.resolve({ outcome: 'refused', code: 'wsl_move_unavailable' }),
      start: () => Promise.resolve({ outcome: 'refused', code: 'wsl_move_unavailable' }),
      cancel: () => Promise.resolve(false),
      listUnfinished: () => Promise.resolve([]),
      isRunning: () => Promise.resolve(false),
      useProjectHereAgain: () => Promise.resolve({ released: false, reason: 'gated-off' }),
      onProgress: () => () => {},
      listOrchestrator: () => Promise.resolve([]),
      orchestratorUserAction: () => Promise.resolve(null),
      orchestratorProjectOpened: () => Promise.resolve(),
      onOrchestratorStatus: () => () => {},
      onOrchestratorSleptPanesRequest: () => () => {},
      answerOrchestratorSleptPanes: () => Promise.resolve()
    },
    // Desktop-only: a web client never converts this computer's projects.
    wslDriveUnc: {
      convert: () => Promise.resolve({ outcome: 'refused', blockers: [] }),
      listPendingRendererRewrites: () => Promise.resolve([]),
      recordStoreRewritten: () => Promise.resolve({ recorded: false, reason: 'gated-off' })
    },
    pwsh: {
      isAvailable: () => callRuntimeResult<boolean>('host.pwsh.isAvailable').catch(() => false)
    },
    gitBash: {
      isAvailable: () => callRuntimeResult<boolean>('host.gitBash.isAvailable').catch(() => false)
    },
    ...createWebAgentStatusApi(),
    ...createWebMobileApi(),
    ...createWebTelemetryApi()
  }
  const tauriNative = createTauriNativePreloadApi()
  if (baseApi.settings && tauriNative.settings) {
    Object.assign(baseApi.settings, tauriNative.settings)
  }
  if (baseApi.ui && tauriNative.ui) {
    Object.assign(baseApi.ui, tauriNative.ui)
  }
  if (baseApi.shell && tauriNative.shell) {
    Object.assign(baseApi.shell, tauriNative.shell)
  }
  if (baseApi.browser && tauriNative.browser) {
    Object.assign(baseApi.browser, tauriNative.browser)
  }
  if (baseApi.pty && tauriNative.pty) {
    Object.assign(baseApi.pty, tauriNative.pty)
  }
  return {
    ...baseApi,
    ...(tauriNative.app ? { app: tauriNative.app } : {}),
    ...(tauriNative.platform ? { platform: tauriNative.platform } : {}),
    ...(tauriNative.repos ? { repos: tauriNative.repos } : {}),
    ...(tauriNative.cli ? { cli: tauriNative.cli } : {})
  }
}
