import type { RuntimeServiceCommandSurface } from '../../construction/runtime-service-command-surface'
import type { MioRuntimeWithCloseStructuredAgentSessionTab as ChatPresentation } from '../../session-tabs/chat/structured-session-tab-close'
import type { ResolvedWorktree } from '../../workspaces/catalog/runtime-worktree-path-identity'
import type { ExecutionHostId } from '../../../../shared/execution-host/execution-host'
import type { WorkspaceSessionState } from '../../../../shared/workspace-session/workspace-session-state-types'
import type { BrowserNetworkExecutionHost } from '../../../../shared/browser/client-hosting/browser-network-execution-host'
import type { RuntimeDesktopWindow } from '../../construction/runtime-desktop-surface'
import type { BrowserSessionTabSelectionOptions } from '../../browser/tabs/browser-tab-create-publication'
import type { RuntimeAccountController } from '../../agent-session/environment/runtime-account-controller'
import type { RuntimeStore } from '../../construction/runtime-store-contract'
import type { PtyLivenessVerdict } from '../../../../shared/terminal/pty/lifecycle/pty-liveness-verdict'
import type {
  RuntimeTerminalClose,
  RuntimeTerminalRead
} from '../../../../shared/terminal/runtime/runtime-terminal-contracts'
import type { ExactWorkerProviderSession } from '../../../../shared/orchestration/workers/orchestration-worker-output'
import type { RuntimeProviderSnapshotReadOptions } from '../output/provider-snapshot-read-options'
import { MioRuntimeWithFitOverrideListeners } from '../lifecycle/terminal-view-resources'
import type { RuntimeTerminalDriverState } from '../../../../shared/remote-runtime/session-graph/runtime-session-contracts'
import type {
  ApplyLayoutResult,
  PtyLayoutTarget,
  LayoutQueueEntry,
  PtyLayoutState
} from '../layout/terminal-layout-state'
import { getRuntimeBrowserWorkspaceProfiles } from '../../browser/commands/runtime-browser-workspace-profiles'

import { RuntimeTerminalDriverController } from './runtime-terminal-driver-controller'
import { RemoteDesktopTerminalFloor } from '../layout/remote-desktop-terminal-floor'
import { HEADLESS_RUNTIME_WINDOW_ID } from '../../../../shared/remote-runtime/session-graph/runtime-session-contracts'
import type { StatsCollector } from '../../../stats/collector'
import { RuntimeRemoteFetchController } from '../../repositories/runtime-remote-fetch-controller'
import { RuntimeWorktreeBaseReconciliation } from '../../workspaces/metadata/runtime-worktree-base-reconciliation'
import { RuntimeWorktreeRemovalInFlight } from '../../workspaces/removal/runtime-worktree-removal-in-flight'
import type { ServeBrowserPageState } from '../../browser/headless/serve-browser-tab-layout'
import { createRuntimeTerminalBrowserResources } from './runtime-terminal-browser-resources'

export abstract class MioRuntimeWithTerminalDrivers extends MioRuntimeWithFitOverrideListeners {
  abstract currentLocalStructuredSessionPresentation(
    ...args: Parameters<ChatPresentation['currentLocalStructuredSessionPresentation']>
  ): ReturnType<ChatPresentation['currentLocalStructuredSessionPresentation']>

  abstract captureStructuredAgentSessionPresentation(
    ...args: Parameters<ChatPresentation['captureStructuredAgentSessionPresentation']>
  ): ReturnType<ChatPresentation['captureStructuredAgentSessionPresentation']>

  abstract removeCapturedStructuredSessionSavedTabs(
    ...args: Parameters<ChatPresentation['removeCapturedStructuredSessionSavedTabs']>
  ): ReturnType<ChatPresentation['removeCapturedStructuredSessionSavedTabs']>

  declare registerSubscriptionCleanup: RuntimeServiceCommandSurface['registerSubscriptionCleanup']
  declare cleanupSubscription: RuntimeServiceCommandSurface['cleanupSubscription']

  protected abstract resolveBrowserWorkspace(selector: string): Promise<ResolvedWorktree>
  protected abstract resolveBrowserNetworkExecutionHostForWorktree(worktree?: {
    id: string
    repoId?: string
    hostId?: ExecutionHostId
  }): BrowserNetworkExecutionHost | Promise<BrowserNetworkExecutionHost>
  abstract getAuthoritativeWindow(missingWindowMessage?: string): RuntimeDesktopWindow
  protected abstract getAvailableAuthoritativeWindow(): RuntimeDesktopWindow | null
  protected abstract markHeadlessBrowserSessionTabActive(
    worktreeId: string | undefined,
    browserPageId: string,
    options: BrowserSessionTabSelectionOptions
  ): Promise<void>
  abstract notifyMobileSessionTabsChanged(worktreeId?: string): void
  protected abstract getWorkspaceSessionHostIdForWorktree(worktreeId: string): ExecutionHostId
  protected abstract setWorkspaceSessionForWorktree(
    worktreeId: string,
    session: WorkspaceSessionState
  ): void
  declare protected readonly accounts: RuntimeAccountController
  declare protected readonly getPairedDeviceNameFn: (pairedDeviceId: string) => string | null
  abstract retireRuntimeOwnedBrowserSessionTab(worktreeId: string, browserPageId: string): boolean
  protected abstract resolveEmulatorWorkspaceId(selector: string): Promise<string>
  protected abstract resolveEmulatorCleanupWorkspaceId(selector: string): Promise<string>
  abstract requireStore(): RuntimeStore
  abstract getRuntimeId(): string
  abstract hasRawTerminalViewSubscriber(ptyId: string): boolean
  abstract resolveTerminalHandleByProcessIncarnation(
    processIncarnation: string,
    serializedHostScope: string | null
  ): string | null
  abstract getTerminalLivenessVerdict(handle: string): PtyLivenessVerdict | null
  abstract checkTerminalAgentPresence(
    handle: string,
    exitedSince: number
  ): Promise<'live' | 'unverifiable' | 'exited' | null>
  abstract ensureStructuredAgentSessionHost(): Promise<void>
  abstract inspectTerminalProcessIncarnationLiveness(
    processIncarnation: string,
    serializedHostScope: string | null
  ): Promise<'live' | 'exited' | 'unverifiable'>
  abstract closeTerminal(handle: string): Promise<RuntimeTerminalClose>
  abstract getExactWorkerProviderSession(
    handle: string,
    observedAfter: number
  ): ExactWorkerProviderSession | null
  abstract readTerminal(
    handle: string,
    opts?: {
      cursor?: number
      limit?: number
      screen?: boolean
    },
    providerSnapshot?: RuntimeProviderSnapshotReadOptions
  ): Promise<RuntimeTerminalRead>

  abstract getDriver(ptyId: string): RuntimeTerminalDriverState
  protected abstract enqueueLayout(
    ptyId: string,
    target: PtyLayoutTarget
  ): Promise<ApplyLayoutResult>
  abstract mobileTookFloor(
    ptyId: string,
    clientId: string,
    previousFloor?: RuntimeTerminalDriverState,
    isCurrent?: () => boolean
  ): Promise<void>
  protected abstract resolveDesktopRestoreTarget(ptyId: string): { cols: number; rows: number }
  abstract getTerminalSize(ptyId: string): { cols: number; rows: number } | null

  // Mobile ownership locks desktop input/resize in both renderer and main; clientId selects the active phone viewport (docs/mobile-presence-lock.md).
  protected readonly terminalDrivers = new RuntimeTerminalDriverController({
    notifyChanged: (ptyId, next) => this.notifier?.terminalDriverChanged(ptyId, next),
    canClaimMobileFloor: (ptyId, clientId) => {
      const softLeaver = this.pendingSoftLeavers.get(ptyId)
      return this.mobileSubscribers.get(ptyId)?.has(clientId) || softLeaver?.clientId === clientId
    },
    commitMobileFloor: (ptyId, clientId, previousFloor, isCurrent) =>
      this.mobileTookFloor(ptyId, clientId, previousFloor, isCurrent)
  })

  private readonly terminalBrowserResources = createRuntimeTerminalBrowserResources({
    getRuntimeId: () => this.getRuntimeId(),
    getAgentBrowserBridge: () => this.agentBrowserBridge,
    resolveWorkspaceSelector: (selector) => this.resolveBrowserWorkspace(selector),
    resolveBrowserWorkspace: (selector) => this.resolveBrowserWorkspace(selector),
    getRuntimeBrowserWorkspaceProfiles: (workspace) =>
      getRuntimeBrowserWorkspaceProfiles(this.store, workspace),
    resolveBrowserNetworkExecutionHost: (worktree) =>
      this.resolveBrowserNetworkExecutionHostForWorktree(worktree),
    getPairedDeviceName: (pairedDeviceId) => this.getPairedDeviceNameFn(pairedDeviceId),
    getAuthoritativeWindow: () => this.getAuthoritativeWindow(),
    getAvailableAuthoritativeWindow: () => this.getAvailableAuthoritativeWindow(),
    markHeadlessBrowserSessionTabActive: (worktreeId, browserPageId, options) =>
      this.markHeadlessBrowserSessionTabActive(worktreeId, browserPageId, options),
    notifyMobileSessionTabsChanged: (worktreeId) => this.notifyMobileSessionTabsChanged(worktreeId),
    retireRuntimeOwnedBrowserSessionTab: (worktreeId, browserPageId) =>
      this.retireRuntimeOwnedBrowserSessionTab(worktreeId, browserPageId),
    getOffscreenBrowserBackend: () => this.offscreenBrowserBackend,
    getWorkspaceSessionForWorktree: (worktreeId) => this.getWorkspaceSessionForWorktree(worktreeId),
    getWorkspaceSessionHostIdForWorktree: (worktreeId) =>
      this.getWorkspaceSessionHostIdForWorktree(worktreeId),
    saveWorkspaceSession: (worktreeId, session) =>
      this.setWorkspaceSessionForWorktree(worktreeId, session),
    requireStore: () => this.requireStore(),
    applyBrowserLayout: async (command, hostIds) => {
      const applyLayoutCommand = this.requireStore().applyLayoutCommand
      if (!applyLayoutCommand) {
        throw new Error('layout_store_unavailable')
      }
      return applyLayoutCommand(command, hostIds)
    },
    getEmulatorBridge: () => this.emulatorBridge,
    resolveEmulatorWorkspaceId: (selector) => this.resolveEmulatorWorkspaceId(selector),
    resolveEmulatorCleanupWorkspaceId: (selector) =>
      this.resolveEmulatorCleanupWorkspaceId(selector),
    store: this.store,
    mobileSessionTabsByWorktree: this.mobileSessionTabsByWorktree,
    getAccounts: () => this.accounts,
    notifier: this.notifier,
    registerSubscriptionCleanup: (subscriptionId, cleanup, connectionId) =>
      this.registerSubscriptionCleanup(subscriptionId, cleanup, connectionId),
    cleanupSubscription: (subscriptionId) => this.cleanupSubscription(subscriptionId)
  })

  readonly serveBrowserTabs = this.terminalBrowserResources.serveBrowserTabs

  serveBrowserPageNavigated(page: ServeBrowserPageState): void {
    void this.serveBrowserTabs.navigated(page)
  }

  protected readonly edgeCommands = this.terminalBrowserResources.edgeCommands

  // Tests and diagnostics replace screencast startup; other edge methods stay pre-bound.
  protected browserCommands = this.terminalBrowserResources.browserCommands

  protected readonly browserDrivers = this.terminalBrowserResources.browserDrivers

  protected readonly remoteDesktopFloor = new RemoteDesktopTerminalFloor({
    isMobileDriven: (ptyId) => this.getDriver(ptyId).kind === 'mobile',
    isPhoneFitHeld: (ptyId) => this.terminalFitOverrides.has(ptyId),
    getTerminalSize: (ptyId) => this.getTerminalSize(ptyId) ?? null,
    resolveHostTarget: (ptyId) => this.resolveDesktopRestoreTarget(ptyId),
    hostShowsTerminals: () => this.authoritativeWindowId !== HEADLESS_RUNTIME_WINDOW_ID,
    applyLayout: async (ptyId, target) => {
      this.freshSubscribeGuard.add(ptyId)
      try {
        return await this.enqueueLayout(ptyId, target)
      } finally {
        this.freshSubscribeGuard.delete(ptyId)
      }
    }
  })

  // Keep the leaving client snapshot by PTY for ~250ms so reconnects/older clients avoid banner flashes and capturing phone-fit restore baselines (docs/mobile-presence-lock.md).
  protected pendingSoftLeavers = new Map<
    string,
    {
      clientId: string
      timer: ReturnType<typeof setTimeout>
      record: {
        clientId: string
        viewport: { cols: number; rows: number } | null
        wasResizedToPhone: boolean
        previousCols: number | null
        previousRows: number | null
        subscribedAt: number
        lastActedAt: number
      }
    }
  >()

  // Preserve actual renderer pane geometry; phone-fit resizes overwrite ptySizes and must not become desktop restore baselines.
  protected lastRendererSizes = new Map<string, { cols: number; rows: number }>()

  // Desktop-fit notifications remeasure all panes, sometimes at wrong full width; suppress renderer resizes for 200ms after the server sets correct sizes.
  protected resizeSuppressedUntil = 0

  // Delay restore 300ms to avoid tab-switch thrashing; key by PTY so one client leaving two terminals retains both timers.
  protected pendingRestoreTimers = new Map<
    string,
    { timer: ReturnType<typeof setTimeout>; clientId: string }
  >()

  // Inline resized events carry fresh scrollback and monotonic layout seq so mobile drops stale transitions (docs/mobile-terminal-layout-state-machine.md).
  protected resizeListeners = new Map<
    string,
    Set<
      (event: {
        cols: number
        rows: number
        displayMode: string
        reason: string
        seq?: number
      }) => void
    >
  >()

  // applyLayout alone writes layout, fit overrides and PTY resize; triggers enter enqueueLayout (docs/mobile-terminal-layout-state-machine.md).
  protected layouts = new Map<string, PtyLayoutState>()

  // Serialize resize awaits to preserve seq order; coalesce only same-kind/same-owner viewport ticks, retaining mode/floor changes and other owners for fairness.
  protected layoutQueues = new Map<string, LayoutQueueEntry>()

  // The first subscribe creates the layout entry; bypass the missing-entry short circuit until that enqueue resolves.
  protected freshSubscribeGuard = new Set<string>()

  protected stats: StatsCollector | null = null

  // Why: create and drift probes must share one fetch/freshness owner.
  protected readonly remoteFetches = new RuntimeRemoteFetchController()

  protected readonly worktreeBaseReconciliation = new RuntimeWorktreeBaseReconciliation(
    this.remoteFetches,
    () => this.notifier
  )

  protected readonly removeManagedWorktreeInFlight = new RuntimeWorktreeRemovalInFlight()
}
