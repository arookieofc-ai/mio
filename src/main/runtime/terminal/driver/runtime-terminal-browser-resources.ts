import type { BrowserBackend } from '../../../browser/browser-backend'
import type { EmulatorBridge } from '../../../emulator/emulator-bridge'
import type { BrowserNetworkExecutionHost } from '../../../../shared/browser/client-hosting/browser-network-execution-host'
import type { BrowserSessionTabSelectionOptions } from '../../browser/tabs/browser-tab-create-publication'
import type { ExecutionHostId } from '../../../../shared/execution-host/execution-host'
import type { RuntimeStore } from '../../construction/runtime-store-contract'
import type { RuntimeDesktopWindow } from '../../construction/runtime-desktop-surface'
import type { RuntimeAccountController } from '../../agent-session/environment/runtime-account-controller'
import type { RuntimeAgentBrowserBridge } from '../../browser/commands/runtime-agent-browser-bridge'
import type { RuntimeBrowserCommandHost } from '../../browser/commands/browser-command-contracts'
import type { WorkspaceSessionState } from '../../../../shared/workspace-session/workspace-session-state-types'
import type { RuntimeNotifier } from '../../client/events/runtime-notifier-contract'
import { RuntimeEdgeCommandController } from '../../construction/runtime-edge-command-controller'
import { getBrowserHostLeaseRegistry } from '../../browser-host/leases/browser-host-lease-registry-instance'
import { getRuntimeBrowserPageRegistry } from '../../browser/client-pages/runtime-browser-page-registry'
import { getBrowserHostRequestRegistry } from '../../browser-host/leases/browser-host-request-registry'
import { RuntimeBrowserDriverController } from '../../browser/driver/runtime-browser-driver-controller'
import { ServeBrowserTabs } from '../../browser/headless/serve-browser-tabs'
import { runtimeBrowserCommandsFactoryIsHeadless } from '../../browser/installation/runtime-browser-commands-factory'
import { readBrowserTabBar } from '../../browser/tabs/browser-tab-listing'
import { readSavedBrowserPageAnnotations } from '../../browser/tabs/browser-tab-annotations'
import { parseWorkspaceKey } from '../../../../shared/workspace/identity/workspace-scope'
import { getRepoIdFromWorktreeId } from '../../../../shared/worktree/id'
import {
  remoteCliBrowserScopeWorkspaceId,
  resolveRemoteCliBrowserScopeSelector
} from '../../desktop-browser-bridge/remote-cli-browser-scope'
import type { getRuntimeBrowserWorkspaceProfiles } from '../../browser/commands/runtime-browser-workspace-profiles'
import type { RuntimeMobileSessionTabsSnapshot } from '../../../../shared/remote-runtime/session-graph/runtime-session-contracts'
import { getWorkspaceSessionBrowserTabIds } from '../../../../shared/workspace-session/workspace-session-tab-activity'
import type {
  LayoutApplyOutcome,
  LayoutCommand
} from '../../../../shared/workspace-layout/workspace-layout-command-types'

export type RuntimeTerminalBrowserResourceDependencies = {
  getRuntimeId(): string
  getAgentBrowserBridge(): RuntimeAgentBrowserBridge | null
  resolveWorkspaceSelector(
    selector: string
  ): Promise<{ id: string; repoId?: string; hostId?: ExecutionHostId }>
  resolveBrowserWorkspace(
    selector: string
  ): Promise<{ id: string; repoId?: string; hostId?: ExecutionHostId }>
  getRuntimeBrowserWorkspaceProfiles(workspace: {
    id: string
    repoId?: string
    hostId?: ExecutionHostId
  }): ReturnType<typeof getRuntimeBrowserWorkspaceProfiles>
  resolveBrowserNetworkExecutionHost(worktree?: {
    id: string
    repoId?: string
    hostId?: ExecutionHostId
  }): BrowserNetworkExecutionHost | Promise<BrowserNetworkExecutionHost>
  getPairedDeviceName(pairedDeviceId: string): string | null
  getAuthoritativeWindow(): RuntimeDesktopWindow
  getAvailableAuthoritativeWindow(): RuntimeDesktopWindow | null
  markHeadlessBrowserSessionTabActive(
    worktreeId: string | undefined,
    browserPageId: string,
    options: BrowserSessionTabSelectionOptions
  ): Promise<void>
  notifyMobileSessionTabsChanged(worktreeId?: string): void
  retireRuntimeOwnedBrowserSessionTab(worktreeId: string, browserPageId: string): boolean
  getOffscreenBrowserBackend(): BrowserBackend | null
  getWorkspaceSessionForWorktree(worktreeId: string): WorkspaceSessionState | null
  getWorkspaceSessionHostIdForWorktree(worktreeId: string): ExecutionHostId
  saveWorkspaceSession(worktreeId: string, session: WorkspaceSessionState): void
  requireStore(): RuntimeStore
  applyBrowserLayout(
    command: LayoutCommand,
    hostIds?: readonly ExecutionHostId[]
  ): Promise<LayoutApplyOutcome>
  getEmulatorBridge(): EmulatorBridge | null
  resolveEmulatorWorkspaceId(selector: string): Promise<string>
  resolveEmulatorCleanupWorkspaceId(selector: string): Promise<string>
  store: RuntimeStore | null
  mobileSessionTabsByWorktree: ReadonlyMap<string, RuntimeMobileSessionTabsSnapshot>
  getAccounts(): RuntimeAccountController
  notifier: Pick<RuntimeNotifier, 'browserDriverChanged' | 'browserRemoteViewersChanged'> | null
  registerSubscriptionCleanup(
    subscriptionId: string,
    cleanup: () => void | Promise<void>,
    connectionId?: string
  ): void
  cleanupSubscription(subscriptionId: string): void
}

type RuntimeTerminalBrowserResources = {
  serveBrowserTabs: ServeBrowserTabs
  edgeCommands: RuntimeEdgeCommandController
  browserCommands: ReturnType<RuntimeEdgeCommandController['getBrowserCommands']>
  browserDrivers: RuntimeBrowserDriverController
}

export function createRuntimeTerminalBrowserResources(
  deps: RuntimeTerminalBrowserResourceDependencies
): RuntimeTerminalBrowserResources {
  const serveBrowserTabs = new ServeBrowserTabs({
    backend: () =>
      deps.getAvailableAuthoritativeWindow() ? null : deps.getOffscreenBrowserBackend(),
    canWriteLayout: () =>
      !deps.getAvailableAuthoritativeWindow() &&
      (!!deps.getOffscreenBrowserBackend() || runtimeBrowserCommandsFactoryIsHeadless()),
    livePageIds: (worktreeId) =>
      new Set(
        (deps.getAgentBrowserBridge()?.tabList?.(worktreeId).tabs ?? []).map(
          (tab) => tab.browserPageId
        )
      ),
    savedWorktreeIds: () =>
      (deps.store?.getWorkspaceSessionHostIds?.() ?? []).flatMap((hostId) =>
        getWorkspaceSessionBrowserTabIds(deps.store?.getWorkspaceSession?.(hostId))
      ),
    session: (worktreeId) => deps.getWorkspaceSessionForWorktree(worktreeId),
    hostId: (worktreeId) => deps.getWorkspaceSessionHostIdForWorktree(worktreeId),
    save: (worktreeId, session) => deps.saveWorkspaceSession(worktreeId, session),
    sendLayoutCommand: (command, hostId) => deps.applyBrowserLayout(command, [hostId])
  })

  const browserHost: RuntimeBrowserCommandHost = {
    getRuntimeId: () => deps.getRuntimeId(),
    getAgentBrowserBridge: () => deps.getAgentBrowserBridge(),
    resolveWorkspaceSelector: (selector) =>
      resolveRemoteCliBrowserScopeSelector(selector) ?? deps.resolveWorkspaceSelector(selector),
    resolveBrowserWorkspace: (selector) =>
      resolveRemoteCliBrowserScopeSelector(selector) ?? deps.resolveBrowserWorkspace(selector),
    getBrowserWorkspaceProfiles: (workspace) => deps.getRuntimeBrowserWorkspaceProfiles(workspace),
    getBrowserHostLeaseRegistry: () => getBrowserHostLeaseRegistry(deps),
    getBrowserHostRequestRegistry: () => getBrowserHostRequestRegistry(deps),
    getPairedDeviceName: (pairedDeviceId) => deps.getPairedDeviceName(pairedDeviceId),
    getRuntimeBrowserPageRegistry: () => getRuntimeBrowserPageRegistry(deps),
    resolveBrowserNetworkExecutionHost: (worktree) =>
      deps.resolveBrowserNetworkExecutionHost(worktree),
    getAuthoritativeWindow: () => deps.getAuthoritativeWindow(),
    getAvailableAuthoritativeWindow: () => deps.getAvailableAuthoritativeWindow(),
    getOffscreenBrowserBackend: () => deps.getOffscreenBrowserBackend(),
    markHeadlessBrowserSessionTabActive: deps.markHeadlessBrowserSessionTabActive.bind(deps),
    notifyHeadlessBrowserSessionTabsChanged: (worktreeId) =>
      deps.notifyMobileSessionTabsChanged(worktreeId),
    readBrowserPageAnnotations: (browserPageId) =>
      readSavedBrowserPageAnnotations(deps.store, browserPageId),
    readBrowserTabBar: (worktreeId) =>
      readBrowserTabBar(deps.mobileSessionTabsByWorktree, worktreeId, (id) => {
        if (id === remoteCliBrowserScopeWorkspaceId()) {
          return true
        }
        const scope = parseWorkspaceKey(id)
        return scope?.type === 'folder'
          ? (deps.store?.getFolderWorkspaces?.() ?? []).some(
              (workspace) => workspace.id === scope.folderWorkspaceId
            )
          : (deps.store?.getRepos() ?? []).some((repo) => repo.id === getRepoIdFromWorktreeId(id))
      }),
    retireRuntimeOwnedBrowserSessionTab: (worktreeId, browserPageId) =>
      deps.retireRuntimeOwnedBrowserSessionTab(worktreeId, browserPageId),
    serveBrowserTabs
  }

  let edgeCommands: RuntimeEdgeCommandController
  let browserCommands: ReturnType<RuntimeEdgeCommandController['getBrowserCommands']>
  const browserDrivers = new RuntimeBrowserDriverController({
    notifyChanged: (browserPageId, next) =>
      deps.notifier?.browserDriverChanged?.(browserPageId, next),
    cancelScreencast: (browserPageId) => edgeCommands.cancelScreencast(browserPageId)
  })

  edgeCommands = new RuntimeEdgeCommandController({
    jiraHost: {
      getSettings: () => deps.requireStore().getSettings(),
      getAgentEnvironment: () => deps.getAccounts().getCommitMessageAgentEnvironment()
    },
    browserHost,
    getBrowserCommands: () => browserCommands,
    screencast: {
      registerSubscriptionCleanup: (subscriptionId, cleanup, connectionId) =>
        deps.registerSubscriptionCleanup(
          subscriptionId,
          () => {
            void cleanup()
          },
          connectionId
        ),
      cleanupSubscription: (subscriptionId) => deps.cleanupSubscription(subscriptionId),
      getDriver: (browserPageId) => browserDrivers.get(browserPageId),
      setDriver: (browserPageId, next) => browserDrivers.set(browserPageId, next),
      notifyRemoteViewersChanged: (browserPageId, hasRemoteViewers) =>
        deps.notifier?.browserRemoteViewersChanged?.(browserPageId, hasRemoteViewers)
    },
    emulatorHost: {
      getEmulatorBridge: () => deps.getEmulatorBridge(),
      resolveEmulatorWorkspaceId: (selector) => deps.resolveEmulatorWorkspaceId(selector),
      resolveEmulatorCleanupWorkspaceId: (selector) =>
        deps.resolveEmulatorCleanupWorkspaceId(selector),
      getAuthoritativeWindow: () => deps.getAuthoritativeWindow(),
      getSettings: () => deps.requireStore().getSettings(),
      updateEmulatorSettings: (updates) => {
        const store = deps.requireStore()
        if (!store.updateSettings) {
          throw new Error('This host cannot save emulator preferences.')
        }
        store.updateSettings(updates, { notifyListeners: true })
      }
    }
  })

  browserCommands = edgeCommands.getBrowserCommands()
  return { serveBrowserTabs, edgeCommands, browserCommands, browserDrivers }
}
