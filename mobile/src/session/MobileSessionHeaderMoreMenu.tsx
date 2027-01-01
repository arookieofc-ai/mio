import { useEffect, useState, type RefObject } from 'react'
import type { HostInstance } from 'react-native'
import { ALargeSmall, Columns2, SquareChevronRight } from 'lucide-react-native'
import { MobileAgentSessionHistoryIcon } from '../agent-history/MobileAgentSessionHistoryIcon'
import type { ActionSheetAction } from '../components/sheets/ActionSheetModal'
import { PullDownMenu } from '../components/nav-bar/PullDownMenu'
import { useMobileColors } from '../theme/use-mobile-color-scheme'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import type { MobileSessionController } from './use-mobile-session-controller'
import { getMobileNativeChatCliForkActions } from './native-chat/history/mobile-native-chat-cli-fork'
import {
  getMobileTerminalChatContinuationActions,
  resolveMobileTerminalChatContinuation
} from './native-chat/history/mobile-terminal-chat-continuation-actions'
import { continueMobileTerminalInChat } from './mobile-terminal-chat-continuation'
import { useWorkspaceOnPairedHost } from '../navigation/workspace-execution-host'
import type { MobileSessionTab } from './tabs/mobile-session-tabs'
import {
  mobileSessionHeaderMenuScopeKey,
  resolveMobileSessionHeaderMenu
} from './mobile-header-menu-target'

type Props = {
  controller: MobileSessionController
  anchorRef: RefObject<HostInstance | null>
}

export function MobileSessionHeaderMoreMenu({ controller, anchorRef }: Props) {
  const colors = useMobileColors()
  const t = useMobileTranslation()
  const {
    hostId,
    worktreeId,
    setHeaderMoreActionsTarget,
    setShowTerminalLayout,
    setTextSizeSheet
  } = controller
  const scopeKey = mobileSessionHeaderMenuScopeKey(hostId, worktreeId)
  const menu = resolveMobileSessionHeaderMenu({
    target: controller.headerMoreActionsTarget,
    scopeKey,
    activeSessionTabId: controller.activeSessionTabId,
    sessionTabs: controller.sessionTabs
  })
  useEffect(() => {
    if (menu.stale) {
      setHeaderMoreActionsTarget(null)
    }
  }, [menu.stale, setHeaderMoreActionsTarget])
  // Hold the last open tab across the close fade so rows stay stable while fading out.
  const [renderedTab, setRenderedTab] = useState<MobileSessionTab | null>(null)
  if (menu.visible && renderedTab !== menu.tab) {
    setRenderedTab(menu.tab)
  }
  const menuTab = menu.visible ? menu.tab : renderedTab
  const workspaceOnPairedHost = useWorkspaceOnPairedHost()
  const tabActionsDisabled = controller.createTabBusy || controller.connState !== 'connected'
  // Files, Source control and Checks live in the tabs sidebar.
  const panels: ActionSheetAction[] = [
    ...(controller.showAgentSessionHistoryAction
      ? [
          {
            id: 'agentHistory',
            label: t('session.headerMoreActionsSheet.agentHistory', 'Agent History'),
            hint: t(
              'session.headerMoreActionsSheet.agentHistoryHint',
              'Browse and resume agent sessions'
            ),
            renderIcon: () => (
              <MobileAgentSessionHistoryIcon size={17} color={colors.textPrimary} strokeWidth={2} />
            ),
            onPress: controller.openAgentSessionHistory
          }
        ]
      : []),
    // Desktop hides quick commands where there is no repo to run them in.
    ...(!controller.isFolderWorkspaceRoute && !controller.isFloatingWorkspaceRoute
      ? [
          {
            id: 'quickCommands',
            label: t('session.header.quickCommands', 'Quick commands'),
            icon: SquareChevronRight,
            disabled: tabActionsDisabled,
            closeBeforePress: true,
            onPress: controller.handleOpenQuickCommands
          }
        ]
      : [])
  ]
  const textSizeSheet = controller.showNativeChat
    ? 'chat'
    : menuTab?.type === 'terminal'
      ? 'terminal'
      : null
  const view: ActionSheetAction[] = [
    ...(controller.canSplitTerminals || controller.terminalSplitActive
      ? [
          {
            id: 'terminalLayout',
            label: t('session.header.terminalLayout', 'Terminal layout'),
            icon: Columns2,
            closeBeforePress: true,
            onPress: () => setShowTerminalLayout(true)
          }
        ]
      : []),
    ...(textSizeSheet
      ? [
          {
            id: 'textSize',
            label: t('session.header.textSize', 'Text size'),
            icon: ALargeSmall,
            closeBeforePress: true,
            onPress: () => setTextSizeSheet(textSizeSheet)
          }
        ]
      : [])
  ]
  const dismiss = () => setHeaderMoreActionsTarget(null)
  const tabs: ActionSheetAction[] = [
    ...getMobileNativeChatCliForkActions({
      controller,
      tab: menuTab?.type === 'agent-session' ? menuTab : null,
      workspaceOnPairedHost,
      onDismiss: dismiss,
      t
    }),
    ...getMobileTerminalChatContinuationActions({
      continuation: resolveMobileTerminalChatContinuation({
        tab: menuTab,
        hostCapabilities: controller.hostCapabilities
      }),
      onDismiss: dismiss,
      onContinue: (continuation) => void continueMobileTerminalInChat(controller, continuation),
      t
    })
  ].map((action) => ({ ...action, disabled: tabActionsDisabled }))
  return (
    <PullDownMenu
      visible={menu.visible}
      anchorRef={anchorRef}
      groups={[panels, view, tabs]}
      onClose={dismiss}
    />
  )
}
