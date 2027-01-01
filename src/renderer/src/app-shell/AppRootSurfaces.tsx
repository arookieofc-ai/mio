import { useTranslation } from 'react-i18next'
import { ModalBoundary, OverlayBoundary } from './root-surfaces/app-root-surface-boundaries'
import { OnboardingLanguageLoading } from '../components/onboarding/OnboardingLanguageLoading'
import { useLanguageReadiness } from '../i18n/language-readiness'
import { memo, Suspense } from 'react'
import { createPortal } from 'react-dom'
import { lazyWithRetry as lazy } from '@/app-shell/startup/lazy-with-retry'
import { useTranslate } from '@/i18n/use-translate'
import { RecoverableRenderErrorBoundary } from '../components/error-boundaries/RecoverableRenderErrorBoundary'
import NewWorkspaceComposerModal from '../components/new-workspace/composer/NewWorkspaceComposerModal'
import { CrashReportDialog } from '../components/crash-report/CrashReportDialog'
import { MarkdownTemplatePicker } from '../components/editor/markdown/documents/MarkdownTemplatePicker'
import RecentTabSwitcher from '../components/tab-bar/recent-switcher/RecentTabSwitcher'
import { SkillFreshnessUpdateDialogHost } from '../components/skills/freshness/SkillFreshnessUpdateDialogHost'
import { StarNagAgentValueMomentObserver } from '../components/star-nag/StarNagAgentValueMomentObserver'
import { NativeChatResumeToasts } from '../components/native-chat-recovery/toast/NativeChatResumeToastHost'
import { McpStaleTerminalsStartupOffer } from '../components/settings/mcp-servers/McpStaleTerminalsStartupOffer'
import { StarNagToastHost } from '../components/star-nag/StarNagToastHost'
import { LanguagePackDiscoveryHost } from '../components/languages/LanguagePackDiscoveryHost'
import { PluginInstallTrustDialogHost } from '../components/plugins/dialogs/PluginInstallTrustDialogHost'
import { TelemetryFirstLaunchSurface } from '../components/onboarding/telemetry/TelemetryFirstLaunchSurface'
import { ZoomOverlay } from './chrome/ZoomOverlay'
import { WslMoveDialogHost } from '../components/wsl-move/WslMoveDialog'
import { AgentCliUpdateFailedDialogHost } from '../components/agent-cli-update/AgentCliUpdateFailedDialogHost'
import { AgentHookNotices } from '../components/agent-hooks/AgentHookNotices'
import { MacosUpdateRequirementHost } from '../components/macos-update-requirement/MacosUpdateRequirementHost'
import { shouldRenderPetOverlay } from '../components/pet/pet-overlay-visibility'
import type { LazyModalId } from '../lazy-modal-mount-state'
import { useAppStore } from '../store/index'
import { shouldMountUpdateCardForStatus } from './root-surfaces/update-notification-visibility'
import { useLazyModalMounts } from './root-surfaces/use-lazy-modal-mounts'
import { AppNotificationCards } from './root-surfaces/AppNotificationCards'
import {
  usePreloadWorktreeJumpPalette,
  WorktreeJumpPalette
} from '../components/worktree-jump/worktree-jump-palette-preload'
import { AiVaultSessionHistoryDialog } from '../components/right-sidebar/ai-vault/session-list/agent-session-history-dialog-preload'
import { usePrefetchAvatarCapability } from '../components/bots/avatar-generation-capability-store'
import { useLocalAgentCliUpdateCheck } from '../components/agent-cli-update/use-local-agent-cli-update-check'
import {
  selectAppRootSurfacePetEnabled,
  selectAppRootSurfaceTelemetryOptedIn,
  selectAppRootSurfaceVoiceEnabled
} from './root-surfaces/app-root-surface-settings'
import type { FloatingWorkspacePanelState } from '../components/floating-terminal/workspace/use-floating-workspace-panel'
import type { OnboardingGate } from './startup/use-onboarding-and-feature-tips'
import {
  ContextualTourOverlay,
  DictationController,
  FloatingTerminalPanel,
  SetupGuideTelemetryObserver,
  SshPassphraseDialog
} from './root-surfaces/app-root-lazy-named-surfaces'

const editorDialogs = new Map([
  ['project-tools', lazy(() => import('../components/editor/tools/ProjectToolsDialog'))],
  ['project-run', lazy(() => import('../components/editor/run/ProjectRunDialog'))],
  ['project-problems', lazy(() => import('../components/editor/problems/ProjectProblemsDialog'))],
  ['editor-bookmarks', lazy(() => import('../components/editor/bookmarks/EditorBookmarksDialog'))]
])
const QuickOpen = lazy(() => import('../components/file-actions/quick-open/QuickOpen'))
const WorkspaceCleanupDialog = lazy(
  () => import('../components/workspace-cleanup/WorkspaceCleanupDialog')
)
const StatusBar = lazy(() =>
  import('../components/status-bar/StatusBar').then((module) => ({ default: module.StatusBar }))
)
const SetupGuideModal = lazy(() => import('../components/setup-guide/SetupGuideModal'))
const FeatureWallModal = lazy(() => import('../components/feature-wall/FeatureWallModal'))
const FeatureTipsModal = lazy(() => import('../components/feature-tips/FeatureTipsModal'))
const AddRepoDialog = lazy(
  () => import('../components/sidebar/project-admission/dialog/AddRepoDialog')
)
const NonGitFolderDialog = lazy(
  () => import('../components/sidebar/project-admission/dialog/NonGitFolderDialog')
)
const AddProjectFromFolderDialog = lazy(
  () => import('../components/sidebar/project-admission/dialog/AddProjectFromFolderDialog')
)
const DiagramViewerModal = lazy(() => import('../components/editor/diagrams/DiagramViewerModal'))
const ProjectAddedDialog = lazy(
  () => import('../components/sidebar/project-admission/completion/ProjectAddedDialog')
)
const NodeDistMirrorDialog = lazy(
  () => import('../components/ssh-host-recovery/NodeDistMirrorDialog')
)
const NativeChatAccountUsageDialog = lazy(
  () => import('../components/native-chat/usage/NativeChatAccountUsageDialog')
)
const DeleteWorktreeDialog = lazy(
  () => import('../components/sidebar/workspace-actions/deletion/DeleteWorktreeDialog')
)
const PreservedBranchBatchReviewModal = lazy(
  () => import('../components/sidebar/workspace-actions/deletion/PreservedBranchBatchReviewModal')
)
const RemoteServerUpdateDialog = lazy(
  () => import('../components/settings/runtime-environments/updates/RemoteServerUpdateDialog')
)
// Load the pet asset/overlay only when enabled.
const PetOverlay = lazy(() => import('../components/pet/PetOverlay'))
// Avoid fetching onboarding assets for users past first launch.
const OnboardingFlow = lazy(() => import('../components/onboarding/OnboardingFlow'))

/** Keep root overlays in stable sibling order; fetch gated chunks only when their surfaces can appear. Memoized so active-workspace App renders skip every root overlay. */
export const AppRootSurfaces = memo(function AppRootSurfaces(props: {
  floatingWorkspace: FloatingWorkspacePanelState
  onboardingGate: OnboardingGate
}): React.JSX.Element {
  const t = useTranslate()
  const { floatingWorkspace, onboardingGate } = props
  // Memoized: subscribe so a language change still repaints its labels.
  useTranslation()
  const languageReady = useLanguageReadiness((state) => state.ready)
  const { mountedLazyModalIds, shouldMountAddRepoDialog } = useLazyModalMounts()
  usePreloadWorktreeJumpPalette()
  usePrefetchAvatarCapability()
  useLocalAgentCliUpdateCheck()
  const activeView = useAppStore((s) => s.activeView)
  const activeModal = useAppStore((s) => s.activeModal)
  const EditorDialog = editorDialogs.get(activeModal ?? '')
  // Subscribe only to consumed settings so unrelated preferences cannot rerender every overlay.
  const voiceEnabled = useAppStore(selectAppRootSurfaceVoiceEnabled)
  const petEnabled = useAppStore(selectAppRootSurfacePetEnabled)
  const telemetryOptedIn = useAppStore(selectAppRootSurfaceTelemetryOptedIn)
  const statusBarSettingVisible = useAppStore((s) => s.statusBarVisible)
  const persistedUIReady = useAppStore((s) => s.persistedUIReady)
  const statusBarVisible = statusBarSettingVisible
  const petVisible = useAppStore((s) => s.petVisible)
  const dictationState = useAppStore((s) => s.dictationState)
  const updateStatus = useAppStore((s) => s.updateStatus)
  const activeContextualTourId = useAppStore((s) => s.activeContextualTourId)
  const hasSshCredentialRequest = useAppStore((s) => s.sshCredentialQueue.length > 0)
  const remoteServerUpdateDialogOpen = useAppStore((s) => s.remoteServerUpdateDialogOpen)

  // Why: the dedicated Bots chat is already persona-led; the desktop pet is visual noise there.
  const renderPetOverlay = shouldRenderPetOverlay({ persistedUIReady, petEnabled, petVisible })

  function renderModal(id: typeof activeModal, Dialog: React.ComponentType, mounted?: boolean) {
    const active = activeModal === id
    return (mounted ?? active) ? (
      <ModalBoundary boundaryId={`modal.${id}`} resetKey={active}>
        <Dialog />
      </ModalBoundary>
    ) : null
  }

  function renderRetainedModal(id: LazyModalId, Dialog: React.ComponentType) {
    return renderModal(id, Dialog, mountedLazyModalIds.has(id))
  }

  return (
    <>
      {floatingWorkspace.shouldMountPanel ? (
        <Suspense fallback={null}>
          <OverlayBoundary
            boundaryId="overlay.floating-workspace"
            resetKey={floatingWorkspace.open}
            title={t('auto.App.1b3024bcd6', 'The floating workspace hit an error.')}
            description={t(
              'auto.App.7cbfbf622f',
              'Retry the floating workspace or close and reopen it.'
            )}
          >
            <FloatingTerminalPanel
              open={floatingWorkspace.open}
              onOpenChange={floatingWorkspace.setOpenWithFocus}
              tourInteractionSnapshot={floatingWorkspace.tourInteractionSnapshotRef.current}
            />
          </OverlayBoundary>
        </Suspense>
      ) : null}
      {statusBarVisible ? (
        <Suspense
          fallback={
            <div
              data-mio-status-bar=""
              className="h-6 min-h-[24px] shrink-0 border-t border-border bg-[var(--bg-titlebar,var(--card))]"
            />
          }
        >
          <OverlayBoundary
            boundaryId="overlay.status-bar"
            resetKey={activeView}
            title={t('auto.App.2e8ff36f94', 'The status bar hit an error.')}
            description={t('auto.App.8a023cea1f', 'Retry the status bar to remount its controls.')}
          >
            <StatusBar floatingTerminalOpen={floatingWorkspace.open} />
          </OverlayBoundary>
        </Suspense>
      ) : null}
      {/* Keep Create in the entry bundle so a stale lazy chunk cannot strand users. */}
      {renderModal('new-workspace-composer', NewWorkspaceComposerModal)}
      <Suspense fallback={null}>
        {renderModal('add-repo', AddRepoDialog, shouldMountAddRepoDialog)}
        {/* Settings can add projects without Sidebar; host its handoff dialogs here too. */}
        {renderModal('confirm-non-git-folder', NonGitFolderDialog)}
        {renderModal('confirm-add-project-from-folder', AddProjectFromFolderDialog)}
        {renderModal('project-added', ProjectAddedDialog)}
        {/* Root hosting prevents chat capture handlers receiving /resume and /usage dialog events. */}
        {renderModal('agent-session-history', AiVaultSessionHistoryDialog)}
        {renderModal('chat-account-usage', NativeChatAccountUsageDialog)}
        {/* Own store, not activeModal: another modal must never evict a running move. */}
        <WslMoveDialogHost />
        {/* Opened by toast, SSH host row and terminal pane. */}
        {renderModal('node-dist-mirror', NodeDistMirrorDialog)}
        <AgentCliUpdateFailedDialogHost />
        <AgentHookNotices />
        {/* The viewer must outlive the virtualized chat row that opened it. */}
        {renderModal('diagram-viewer', DiagramViewerModal)}
      </Suspense>
      {/* Keep lazy root surfaces under the shared Radix Tooltip provider. */}
      <Suspense fallback={null}>
        {renderRetainedModal('workspace-cleanup', WorkspaceCleanupDialog)}
      </Suspense>
      <Suspense fallback={null}>
        {EditorDialog && (
          <ModalBoundary boundaryId={`modal.${activeModal}`} resetKey={activeModal}>
            <EditorDialog />
          </ModalBoundary>
        )}
        {renderRetainedModal('quick-open', QuickOpen)}
        {renderRetainedModal('worktree-palette', WorktreeJumpPalette)}
        {renderRetainedModal('setup-guide', SetupGuideModal)}
        {renderRetainedModal('feature-wall', FeatureWallModal)}
        {renderRetainedModal('feature-tips', FeatureTipsModal)}
      </Suspense>
      {persistedUIReady && (
        <Suspense fallback={null}>
          <SetupGuideTelemetryObserver />
        </Suspense>
      )}
      {activeContextualTourId !== null && (
        <Suspense fallback={null}>
          <ContextualTourOverlay />
        </Suspense>
      )}
      {/* Wait for UI hydration so default visibility cannot flash a saved-hidden pet. */}
      {renderPetOverlay ? (
        <Suspense fallback={null}>
          <OverlayBoundary boundaryId="overlay.pet" resetKey={petVisible}>
            <PetOverlay />
          </OverlayBoundary>
        </Suspense>
      ) : null}
      <MacosUpdateRequirementHost />
      <AppNotificationCards
        activeView={activeView}
        shouldMountUpdateCard={shouldMountUpdateCardForStatus(updateStatus)}
        chatUiHereCornerCardOpen={onboardingGate.chatUiHereCornerCardOpen}
        onChatUiHereCornerCardClose={() => onboardingGate.setChatUiHereCornerCardOpen(false)}
      />
      <OverlayBoundary boundaryId="overlay.native-chat-resume-on-restart" resetKey={activeView}>
        <NativeChatResumeToasts />
        <McpStaleTerminalsStartupOffer />
      </OverlayBoundary>
      <OverlayBoundary boundaryId="overlay.star-nag-toast" resetKey={activeView}>
        <StarNagToastHost />
      </OverlayBoundary>
      <StarNagAgentValueMomentObserver />
      <LanguagePackDiscoveryHost
        onboardingKnown={onboardingGate.onboarding !== null}
        onboardingVisible={onboardingGate.shouldRender}
      />
      <PluginInstallTrustDialogHost />
      {/* Mount once per session; the internal gate selects pre-telemetry users (telemetry-plan.md §First-launch experience). */}
      <OverlayBoundary boundaryId="overlay.telemetry-first-launch" resetKey={telemetryOptedIn}>
        <TelemetryFirstLaunchSurface />
      </OverlayBoundary>
      <OverlayBoundary boundaryId="overlay.zoom" resetKey={activeView}>
        <ZoomOverlay />
      </OverlayBoundary>
      <Suspense fallback={null}>
        {renderModal('delete-worktree', DeleteWorktreeDialog)}
        {renderModal('preserved-branch-review', PreservedBranchBatchReviewModal)}
      </Suspense>
      {hasSshCredentialRequest ? (
        <Suspense fallback={null}>
          <ModalBoundary boundaryId="modal.ssh-passphrase" resetKey={activeModal}>
            <SshPassphraseDialog />
          </ModalBoundary>
        </Suspense>
      ) : null}
      <ModalBoundary boundaryId="modal.markdown-template-picker" resetKey={activeModal}>
        <MarkdownTemplatePicker />
      </ModalBoundary>
      <ModalBoundary
        boundaryId="modal.crash-report"
        reportAsCrash={false}
        resetKey={activeModal}
        title={t('auto.App.722d03aa62', 'The crash report dialog hit an error.')}
        description={t(
          'auto.App.acd66311dc',
          'Use the Help menu after retrying if you still need diagnostics.'
        )}
      >
        <CrashReportDialog />
      </ModalBoundary>
      {onboardingGate.onboarding && onboardingGate.shouldRender
        ? createPortal(
            <Suspense fallback={null}>
              <RecoverableRenderErrorBoundary
                boundaryId="modal.onboarding"
                surface="modal"
                className="fixed inset-0 z-40 bg-background"
                title={t('auto.App.f02d37278a', 'Onboarding hit an error.')}
                description={t(
                  'auto.App.221a95ba38',
                  'Retry onboarding or close it and continue in the app.'
                )}
              >
                {languageReady ? (
                  <OnboardingFlow
                    onboarding={onboardingGate.onboarding}
                    onOnboardingChange={onboardingGate.setOnboarding}
                  />
                ) : (
                  <OnboardingLanguageLoading />
                )}
              </RecoverableRenderErrorBoundary>
            </Suspense>,
            document.body
          )
        : null}
      {(voiceEnabled || dictationState !== 'idle') && (
        <Suspense fallback={null}>
          <OverlayBoundary boundaryId="overlay.dictation" resetKey={activeView}>
            <DictationController />
          </OverlayBoundary>
        </Suspense>
      )}
      <OverlayBoundary boundaryId="overlay.recent-tab-switcher" resetKey={activeView}>
        <RecentTabSwitcher />
      </OverlayBoundary>
      {/* Its live terminal requires the link-routing preference context. */}
      <OverlayBoundary boundaryId="overlay.skill-freshness-update-dialog">
        <SkillFreshnessUpdateDialogHost />
      </OverlayBoundary>
      {remoteServerUpdateDialogOpen && (
        <Suspense fallback={null}>
          <OverlayBoundary boundaryId="overlay.remote-server-update-dialog">
            <RemoteServerUpdateDialog />
          </OverlayBoundary>
        </Suspense>
      )}
    </>
  )
})
