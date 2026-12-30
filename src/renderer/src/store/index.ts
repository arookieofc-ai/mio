import { setAgentFullAccessPolicy } from '../../../shared/agent-launch/permissions/agent-full-access-policy'
import {
  isMioCloudTeamFeatureBlocked,
  MIO_CLOUD_TEAM_POLICY_FLAGS
} from '../../../shared/mio-profiles/mio-cloud-team-policy'
import { logActiveWorkspaceChanges } from './active-workspace-change-log'
import { bindAppRuntimeStatusStore } from './slices/runtime-status/views/app-runtime-status-binding'
import { withStatusTransaction } from './status-transaction/status-transaction-boundary'
import { withBrowserInitializationPresentations } from './slices/browser/hosts/browser-initialization-presentation-store'
import { registerTerminalNoticeShutdownReader } from '@/components/terminal-pane/pty-transport/delivery/pty-notice-exit'
import { registerStructuredSelectionCatalogStore } from '@/lib/agent-session/options/structured-agent-session-selection-controller'
import { canOfferHttpLinkGroupAction } from '@/lib/browser/navigation/http-link-in-group-availability'
import { create, type StateCreator } from 'zustand'
import type { AppState } from './types'
import { createAppStoreSlices } from './app-store-slices'
import { e2eConfig } from '@/app-shell/startup/e2e-config'
import type { createWebRuntimeSessionTerminal } from '@/runtime/hosted-terminals/creation/web-runtime-terminal-creation'
import {
  registerHttpLinkStoreAccessor,
  registerHttpLinkGroupActionAvailability,
  registerWorkspaceHttpLinkBrowserOpener
} from '@/lib/browser/navigation/http-link-routing'
import { registerAppHttpLinkStateAccessor } from '@/lib/browser/navigation/app-http-link-open'
import { registerServerPortForwardStateAccessor } from '@/lib/workspace-ports/server-port-forward-support'
import { installStoreListenerCensus } from './diagnostics/store-listener-census'
import { installSettledSortEpoch } from './slices/ui/settled-sort-epoch'
import { MIO_SIDEBAR_INPUTS_IS_MAIN } from '../../../shared/sidebar-list/feed/sidebar-inputs-switch'
import { withReactCommitCascadeWriteProbe } from './diagnostics/react-commit-cascade-write-probe'
import { withStoreIdentityChurnProbe } from './diagnostics/store-identity-churn-probe'
import { withEditorBufferRecords } from './slices/editor/buffers/editor-buffer-record-lifecycle'
import { withAgentConversationRetention } from './slices/agent-status/conversation/agent-conversation-retention'
import { attachEditorBufferIdentityEvents } from './slices/editor/buffers/editor-buffer-identity-events'
import {
  registerRendererMemoryProfileContributor,
  summarizeStateCollectionSizes
} from '@/diagnostics/memory/renderer-memory-profile'
import { estimateStateCollectionKB } from '@/diagnostics/memory/state-collection-byte-estimate'
import { registerWindowsPathAccessEnvironments } from '@/lib/files/os-open/windows-path-access'
import { registerUncHostWorkspaceRootState } from '@/lib/files/access/unc-host-workspace-roots'
import { STORE_OBSERVER_INSTALLERS } from './store-observer-installers'

// Dev-only churn probe cannot be armed in shipped builds; avoid its per-write wrapper. Cascade probe stays enabled for field crash telemetry.
const withDevelopmentStoreProbes = (createState: StateCreator<AppState, [], []>) =>
  import.meta.env.DEV || e2eConfig.exposeStore
    ? withStoreIdentityChurnProbe(createState)
    : createState

const withAppStoreWritePolicies = (createState: StateCreator<AppState, [], []>) =>
  withAgentConversationRetention(withDevelopmentStoreProbes(createState))

// Presentation ownership follows accepted buffer reconciliation; probes see the caller’s patch.
// Why e2e checks the buffer invariant too: a writer that skips the record must fail there, not drift.
export const useAppStore = create<AppState>()(
  withStatusTransaction(
    withBrowserInitializationPresentations(
      withEditorBufferRecords(
        withAppStoreWritePolicies(
          withReactCommitCascadeWriteProbe((...a) => {
            // Why first: settling inside the bump's own notify means hook subscribers never see it unsettled.
            // Switch point: the stamp-sorted list reads no settled epoch.
            if (!MIO_SIDEBAR_INPUTS_IS_MAIN) {
              installSettledSortEpoch(a[2])
            }
            // Why: the inner api is only reachable here, before create() copies subscribe onto the hook.
            installStoreListenerCensus(a[2])
            return createAppStoreSlices(...a)
          })
        ),
        import.meta.env.DEV || e2eConfig.exposeStore
      ),
      import.meta.env.DEV || e2eConfig.exposeStore
    )
  )
)

bindAppRuntimeStatusStore(useAppStore)
setAgentFullAccessPolicy(() =>
  isMioCloudTeamFeatureBlocked(
    useAppStore.getState().mioProfileAuthStatus,
    MIO_CLOUD_TEAM_POLICY_FLAGS.agentFullAccess
  )
)

registerTerminalNoticeShutdownReader(
  (ptyId) => (useAppStore.getState().pendingPtyShutdownIds[ptyId] ?? 0) > 0
)

for (const install of STORE_OBSERVER_INSTALLERS) {
  install(useAppStore)
}

registerStructuredSelectionCatalogStore({
  read: useAppStore.getState,
  subscribe: useAppStore.subscribe
})
registerHttpLinkStoreAccessor(() => useAppStore.getState(), useAppStore.subscribe)
registerHttpLinkGroupActionAvailability((request) =>
  canOfferHttpLinkGroupAction(useAppStore.getState(), request)
)
registerAppHttpLinkStateAccessor(() => useAppStore.getState())
registerServerPortForwardStateAccessor(() => useAppStore.getState())
attachEditorBufferIdentityEvents(() => useAppStore.getState())
registerWindowsPathAccessEnvironments(() => useAppStore.getState().runtimeEnvironments)
registerUncHostWorkspaceRootState(() => useAppStore.getState())
registerWorkspaceHttpLinkBrowserOpener(async (request) => {
  const { openWorkspaceBrowserTab, openWorkspaceBrowserTabForLink } =
    await import('@/lib/browser/workspace/workspace-browser-tab-open')
  if (request.linkContext) {
    const outcome = await openWorkspaceBrowserTabForLink({
      ...request,
      linkContext: request.linkContext
    })
    if (
      outcome.status === 'failed' ||
      (outcome.status === 'refused' && !request.linkContext.linkIntent?.targetGroupId)
    ) {
      const { intentPresentation, openFailure } =
        await import('@/lib/browser/workspace/workspace-browser-tab-presentation')
      throw openFailure(
        intentPresentation(request.intent, request.url).error,
        `link open ${outcome.status}`,
        undefined,
        outcome.status === 'refused'
          ? { kind: 'link-blocked' }
          : outcome.status === 'failed' && outcome.cause === 'client-create-rejected'
            ? { kind: 'host-error', stage: 'create', code: 'client_create_rejected' }
            : null
      )
    }
    if (
      request.linkContext.linkIntent?.targetGroupId &&
      (outcome.status === 'refused' || outcome.status === 'unsupported')
    ) {
      const { showLinkOpenInGroupRefusedToast } =
        await import('@/components/terminal-pane/links/files/terminal-file-open-in-group-toast')
      showLinkOpenInGroupRefusedToast()
    }
    return outcome.status === 'opened' ? outcome.result.browserPageId : null
  }
  return openWorkspaceBrowserTab(request)
})

// Name largest slices in renderer_memory_highwater breadcrumbs so OOM reports identify growth without local repro.
registerRendererMemoryProfileContributor('store', () =>
  summarizeStateCollectionSizes(useAppStore.getState(), 20)
)

// Sample bytes too: value-weight leaks can add ~700MB through only four entries (97b9e86d).
registerRendererMemoryProfileContributor('storeKB', () =>
  estimateStateCollectionKB(useAppStore.getState(), 16)
)

// Expose store for dev console or VITE_EXPOSE_STORE E2E assertions, avoiding fragile DOM scraping.
if ((import.meta.env.DEV || e2eConfig.exposeStore) && typeof window !== 'undefined') {
  const testWindow = window as unknown as Record<string, unknown>
  testWindow.__store = useAppStore
  if (import.meta.env.DEV) {
    logActiveWorkspaceChanges(useAppStore)
  }
  if (e2eConfig.exposeStore) {
    testWindow.__webRuntimeSessionE2E = {
      createTerminal: async (args: Parameters<typeof createWebRuntimeSessionTerminal>[0]) =>
        (
          await import('@/runtime/hosted-terminals/creation/web-runtime-terminal-creation')
        ).createWebRuntimeSessionTerminal(args)
    }
  }
}
