import { Suspense, useEffect, useState, type JSX } from 'react'
import type { TopLevelView } from '../../../../shared/ui-chrome/ui-chrome-types'
import { lazyWithRetry as lazy } from '@/app-shell/startup/lazy-with-retry'
import { CodexSharedSettingsNoticeCard } from '../../components/terminal-pane/provider-notices/codex-settings/CodexSharedSettingsNoticeCard'
import { NotificationCardStack } from '../../components/notifications/NotificationCardStack'
import { StarNagCard } from '../../components/star-nag/StarNagCard'
import { WorkspaceCleanupRunCard } from '../../components/workspace-cleanup/removal/run/WorkspaceCleanupRunCard'
import { OverlayBoundary } from './app-root-surface-boundaries'
import { useAppStore } from '../../store/index'
import { isPairedWebClientWindow } from '../chrome/desktop-window-chrome'
import { SidebarSectionsIntroHost } from '../../components/sidebar/sections-intro/SidebarSectionsIntroHost'
import { ThreadsStatusTipHost } from '../../components/sidebar/threads/status-tip/ThreadsStatusTipHost'
import { useAgentCliAutoUpdateState } from '../../components/agent-cli-update/use-agent-cli-auto-update-state'

// Same pause as the CLI check, so the card stays out of launch.
const AUTO_UPDATE_CARD_DELAY_MS = 15_000

const AgentCliUpdateCard = lazy(() =>
  import('../../components/agent-cli-update/AgentCliUpdateCard').then((module) => ({
    default: module.AgentCliUpdateCard
  }))
)
const AgentCliAutoUpdateCard = lazy(() =>
  import('../../components/agent-cli-update/AgentCliAutoUpdateCard').then((module) => ({
    default: module.AgentCliAutoUpdateCard
  }))
)

const ChatUiHereCornerCard = lazy(() =>
  import('../../components/feature-tips/ChatUiHereCornerCard').then((module) => ({
    default: module.ChatUiHereCornerCard
  }))
)
const UpdateCard = lazy(() =>
  import('../../components/maintenance/update-card/UpdateCard').then((module) => ({
    default: module.UpdateCard
  }))
)
const UnexpectedSignoutCard = lazy(() =>
  import('../../components/unexpected-signout/UnexpectedSignoutCard').then((module) => ({
    default: module.UnexpectedSignoutCard
  }))
)

/** The bottom-right notification stack and every card that shares it. */
export function AppNotificationCards({
  activeView,
  shouldMountUpdateCard,
  chatUiHereCornerCardOpen,
  onChatUiHereCornerCardClose
}: {
  activeView: TopLevelView
  shouldMountUpdateCard: boolean
  chatUiHereCornerCardOpen: boolean
  onChatUiHereCornerCardClose: () => void
}): JSX.Element {
  // Keep the lazy card chunk unloaded until a host has CLI update state.
  const hasAgentCliUpdates = useAppStore((s) => s.agentCliUpdates.size > 0)
  const autoUpdateRunning = useAppStore((s) =>
    Array.from(s.agentCliUpdates.values()).some((host) =>
      Object.values(host.runs).some((run) => run?.phase === 'queued' || run?.phase === 'running')
    )
  )
  const autoUpdateState = useAgentCliAutoUpdateState()
  const [autoUpdateDismissed, setAutoUpdateDismissed] = useState(false)
  const autoUpdateDue = autoUpdateState?.showCard === true && !autoUpdateDismissed
  const [autoUpdateReady, setAutoUpdateReady] = useState(false)
  useEffect(() => {
    if (!autoUpdateDue) {
      setAutoUpdateReady(false)
      return
    }
    const timer = window.setTimeout(() => setAutoUpdateReady(true), AUTO_UPDATE_CARD_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [autoUpdateDue])
  const showAutoUpdateCard =
    autoUpdateDue && autoUpdateReady && !autoUpdateRunning && autoUpdateState?.status === 'idle'
  // The announcement replaces a manual offer, but never hides an update in progress.
  const showManualCard = hasAgentCliUpdates && (!autoUpdateDue || autoUpdateRunning)

  return (
    <>
      {!isPairedWebClientWindow() ? (
        <OverlayBoundary boundaryId="overlay.sidebar-sections-intro" resetKey={activeView}>
          <SidebarSectionsIntroHost />
        </OverlayBoundary>
      ) : null}
      <NotificationCardStack>
        {chatUiHereCornerCardOpen ? (
          <Suspense fallback={null}>
            <OverlayBoundary boundaryId="overlay.chat-ui-here-corner-card" resetKey={activeView}>
              <ChatUiHereCornerCard onClose={onChatUiHereCornerCardClose} />
            </OverlayBoundary>
          </Suspense>
        ) : null}
        <OverlayBoundary boundaryId="overlay.threads-status-tip" resetKey={activeView}>
          <ThreadsStatusTipHost suppressed={chatUiHereCornerCardOpen} />
        </OverlayBoundary>
        {showAutoUpdateCard ? (
          <Suspense fallback={null}>
            <OverlayBoundary boundaryId="overlay.agent-cli-auto-update-card" resetKey={activeView}>
              <AgentCliAutoUpdateCard onClose={() => setAutoUpdateDismissed(true)} />
            </OverlayBoundary>
          </Suspense>
        ) : null}
        {showManualCard ? (
          <Suspense fallback={null}>
            <OverlayBoundary boundaryId="overlay.agent-cli-update-card" resetKey={activeView}>
              <AgentCliUpdateCard />
            </OverlayBoundary>
          </Suspense>
        ) : null}
        {shouldMountUpdateCard ? (
          <Suspense fallback={null}>
            <OverlayBoundary boundaryId="overlay.update-card" resetKey={activeView}>
              <UpdateCard />
            </OverlayBoundary>
          </Suspense>
        ) : null}
        <Suspense fallback={null}>
          <OverlayBoundary boundaryId="overlay.unexpected-signout" resetKey={activeView}>
            <UnexpectedSignoutCard />
          </OverlayBoundary>
        </Suspense>
        <OverlayBoundary boundaryId="overlay.workspace-cleanup-run" resetKey={activeView}>
          <WorkspaceCleanupRunCard />
        </OverlayBoundary>
        <OverlayBoundary boundaryId="overlay.star-nag" resetKey={activeView}>
          <StarNagCard />
        </OverlayBoundary>
        <OverlayBoundary boundaryId="overlay.codex-shared-settings-notice" resetKey={activeView}>
          <CodexSharedSettingsNoticeCard />
        </OverlayBoundary>
      </NotificationCardStack>
    </>
  )
}
