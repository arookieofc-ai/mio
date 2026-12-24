import type {
  RendererStatusPublication,
  RendererStatusAck
} from '../../../agent-status/renderer-status-publication'
import type {
  CrewSubscriptionAttemptArgs,
  CrewSubscriptionAttemptCallbacks,
  CrewSubscriptionSetupResult
} from '../../../remote-runtime/host-catalog/runtime-environment-subscription-setup'
import type { ManagedMiodPreloadApi } from './managed-miod-api'
import type { RuntimeEnvironmentPortForwardsApi } from '../../../remote-runtime/host-catalog/runtime-environment-port-forward-channel'
import type { WslHostsPreloadApi } from '../wsl/wsl-hosts-api'
import type { RuntimeHostStatusSnapshot } from '../../../remote-runtime/host-status/runtime-host-status'
import type {
  RuntimeRendererSyncWindowGraph,
  RuntimeSyncWindowGraphResult,
  RuntimeStatus,
  RuntimeTerminalDriverState
} from '../../../remote-runtime/session-graph/runtime-session-contracts'
import type { RuntimeRpcResponse } from '../../../remote-runtime/rpc/runtime-rpc-envelope'
import type { ClientHostedBrowserRowsEvent } from '../../../browser/client-hosting/client-hosted-browser-rows'
import type { SidebarInputsChangedEvent } from '../../../sidebar-list/feed/sidebar-inputs-feed-contract'
import type {
  PublicKnownRuntimeEnvironment,
  RuntimeEnvironmentRemoval
} from '../../../remote-runtime/host-catalog/runtime-environments'
import type { VerifyAndAddRuntimeEnvironmentResult } from '../../../remote-runtime/pairing/remote-pairing-verification'
import type {
  BrowserClientHostPlacementPreparationRequest,
  BrowserPageCreationPlacement
} from '../../../browser/client-hosting/browser-client-host-placement'
import type { RemoteRuntimeSharedConnectionDiagnostics } from '../../../remote-runtime/control/remote-runtime-shared-control-types'
import type { WslMiodAccountNotAppliedEvent } from '../../../remote-runtime/wsl-hosts/wsl-miod-account-notice'

export type RuntimeEnvironmentSubscriptionHandle = {
  unsubscribe: () => void
  sendBinary: (bytes: Uint8Array<ArrayBufferLike>) => void
}

export type RuntimeApi = {
  runtime: {
    syncAgentStatus: (batch: RendererStatusPublication) => Promise<RendererStatusAck>
    syncWindowGraph: (
      graph: RuntimeRendererSyncWindowGraph
    ) => Promise<RuntimeSyncWindowGraphResult>
    getStatus: () => Promise<RuntimeStatus>
    call: (args: {
      method: string
      params?: unknown
      timeoutMs?: number
      /** An orchestration mutation's contract and idempotency key, as the CLI sends them. */
      orchestration?: { contractVersion: number; requestId: string }
    }) => Promise<RuntimeRpcResponse<unknown>>
    subscribe: (
      args: { method: string; params?: unknown },
      callback: (response: RuntimeRpcResponse<unknown>) => void
    ) => Promise<RuntimeEnvironmentSubscriptionHandle>
    getTerminalFitOverrides: () => Promise<
      { ptyId: string; mode: 'mobile-fit' | 'remote-desktop-fit'; cols: number; rows: number }[]
    >
    getTerminalDrivers: () => Promise<
      {
        ptyId: string
        driver: RuntimeTerminalDriverState
      }[]
    >
    getBrowserDrivers: () => Promise<
      {
        browserPageId: string
        driver: RuntimeTerminalDriverState
      }[]
    >
    getBrowserRemoteViewerPages?: () => Promise<string[]>
    getClientHostedBrowserRows: () => Promise<ClientHostedBrowserRowsEvent[]>
    restoreTerminalFit: (ptyId: string) => Promise<{ restored: boolean }>
    reclaimBrowserForDesktop: (browserPageId: string) => Promise<{ reclaimed: boolean }>
    onTerminalFitOverrideChanged: (
      callback: (event: {
        ptyId: string
        mode: 'mobile-fit' | 'remote-desktop-fit' | 'desktop-fit'
        cols: number
        rows: number
      }) => void
    ) => () => void
    onTerminalDriverChanged: (
      callback: (event: { ptyId: string; driver: RuntimeTerminalDriverState }) => void
    ) => () => void
    onNativeChatLaunchDraftResolved?: (
      callback: (event: { tabId: string; text: string; createdAt: number }) => void
    ) => () => void
    onBrowserDriverChanged: (
      callback: (event: { browserPageId: string; driver: RuntimeTerminalDriverState }) => void
    ) => () => void
    // Older preloads lack this signal.
    onBrowserRemoteViewersChanged?: (
      callback: (event: { browserPageId: string; hasRemoteViewers: boolean }) => void
    ) => () => void
    onClientHostedBrowserRowsChanged: (
      callback: (event: ClientHostedBrowserRowsEvent) => void
    ) => () => void
    onSidebarInputsChanged: (callback: (event: SidebarInputsChangedEvent) => void) => () => void
    onOrchestrationSessionWorkersChanged?: (
      callback: (event: { sessionId: string }) => void
    ) => () => void
    onPeerMailReturned?: (callback: () => void) => () => void
    onMcpServersChanged?: (callback: () => void) => () => void
  }
  runtimeEnvironments: {
    desktopCreatedChatIds?: () => Promise<string[]>
    getStatusSnapshots: () => Promise<RuntimeHostStatusSnapshot[]>
    onStatusChanged: (callback: (snapshot: RuntimeHostStatusSnapshot) => void) => () => void
    /** Absent in clients that cannot forward a paired server's ports; callers report the feature as unavailable. */
    portForwards?: RuntimeEnvironmentPortForwardsApi
    // Absent in the web client, whose catalog lives in the browser rather than a CLI-editable file.
    onCatalogChanged?: (callback: () => void) => () => void
    list: () => Promise<PublicKnownRuntimeEnvironment[]>
    addFromPairingCode: (args: {
      name: string
      pairingCode: string
    }) => Promise<{ environment: PublicKnownRuntimeEnvironment }>
    verifyAndAddFromPairingCode: (args: {
      name: string
      pairingCode: string
      allowLoopback?: boolean
      allowReversePeer?: boolean
    }) => Promise<VerifyAndAddRuntimeEnvironmentResult>
    setReverseAccess?: (args: {
      selector: string
      allowReversePeer: boolean
    }) => Promise<{ environment: PublicKnownRuntimeEnvironment }>
    /** Replaces a revoked pairing in place; refuses a link for a different server. */
    repairFromPairingCode: (args: {
      selector: string
      pairingCode: string
    }) => Promise<VerifyAndAddRuntimeEnvironmentResult>
    resolve: (args: { selector: string }) => Promise<PublicKnownRuntimeEnvironment>
    remove: (args: { selector: string }) => Promise<RuntimeEnvironmentRemoval>
    disconnect: (args: {
      selector: string
    }) => Promise<{ disconnected: PublicKnownRuntimeEnvironment }>
    connect: (args: {
      selector: string
      timeoutMs?: number
    }) => Promise<RuntimeRpcResponse<RuntimeStatus>>
    getStatus: (args: {
      selector: string
      timeoutMs?: number
      observeOnly?: true
      /** A user-requested check that probes now even while a recent failure is backing off. */
      force?: true
    }) => Promise<RuntimeRpcResponse<RuntimeStatus>>
    onSharedControlDiagnostics?: (
      callback: (event: {
        environmentId: string
        transportGeneration: number
        diagnostics: RemoteRuntimeSharedConnectionDiagnostics
      }) => void
    ) => () => void
    // Absent in the web client, which has no desktop account shim.
    onWslAccountNotApplied?: (
      callback: (event: WslMiodAccountNotAppliedEvent) => void
    ) => () => void
    prepareBrowserClientHostPlacement: (
      args: BrowserClientHostPlacementPreparationRequest
    ) => Promise<BrowserPageCreationPlacement>
    // Resume/online events advance only pending shared-control reconnect timers.
    retryConnectionsNow?: () => Promise<void>
    call: (args: {
      selector: string
      method: string
      params?: unknown
      timeoutMs?: number
      /** Reply budget once the host is reachable; timeoutMs still bounds connect. */
      responseTimeoutMs?: number
      expectedEnvironmentPairingRevision?: number
      expectedEnvironmentRuntimeId?: string
      /** A poll: no use of an idle WSL host, and never wakes one Mio stopped idle. */
      background?: boolean
      /** The user asked for it: it may wake a WSL host Mio stopped idle. */
      wake?: boolean
      personAsked?: boolean
    }) => Promise<RuntimeRpcResponse<unknown>>
    subscribeCrewAttempt?: (
      args: CrewSubscriptionAttemptArgs,
      callbacks: CrewSubscriptionAttemptCallbacks
    ) => Promise<CrewSubscriptionSetupResult>
    cancelSubscription: (args: { subscriptionId: string }) => Promise<void>
    subscribe: (
      args: {
        subscriptionId?: string
        selector: string
        method: string
        params?: unknown
        timeoutMs?: number
        expectedEnvironmentPairingRevision?: number
        expectedEnvironmentRuntimeId?: string
        background?: boolean
        wake?: boolean
        personAsked?: boolean
      },
      callbacks: {
        onResponse: (response: RuntimeRpcResponse<unknown>) => void
        onBinary?: (bytes: Uint8Array<ArrayBufferLike>) => void
        onError?: (error: { code: string; message: string }) => void
        onClose?: () => void
      }
    ) => Promise<RuntimeEnvironmentSubscriptionHandle>
    // Only desktop clients deploy servers over SSH.
    managedMiod?: ManagedMiodPreloadApi
    // Only desktop clients listen on their own loopback for a server's ports.
    // Only Windows desktops (or e2e fakes) host WSL distros.
    wslHosts?: WslHostsPreloadApi
  }
  wsl: {
    isAvailable: () => Promise<boolean>
    listDistros: () => Promise<string[]>
    /** Confirm with the host's registry before forgetting a distro wsl.exe refused as unregistered. */
    confirmUnregisteredDistro: (distro: string) => Promise<boolean>
    /** The `\\wsl.localhost\<distro>` spelling of a path on a drive mapped to a distro share; else null. */
    resolveMappedDrivePath: (path: string) => Promise<string | null>
  }
  pwsh: {
    isAvailable: () => Promise<boolean>
  }
  gitBash: {
    isAvailable: () => Promise<boolean>
  }
}
