import { Fragment } from 'react'
import { MessageSquarePlus, SquareSplitVertical } from 'lucide-react'
import { ShortcutKeyCombo } from '@/components/ui/ShortcutKeyCombo'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import { useShortcutKeyComboDetails } from '@/lib/keyboard/useShortcutLabel'
import { agentForksConversations } from '../../../../../../shared/agent-launch/startup/agent-resume-argv'
import type { NativeChatTabSession } from '../../../tab-bar/session-actions/tab-session-history-switch'
import { useDocumentDarkTheme } from '@/hooks/theme/use-document-dark-theme'
import { useStructuredChatPaneActions } from './use-structured-chat-pane-actions'
import { NativeChatResumeInCliButton } from './NativeChatResumeInCliButton'
import { useBotForWorkspace } from '../../../bots/bot-workspace'
import { BotHomeBanner } from '../../../bots/home-chat/BotHomeBanner'
import { isHostedBotChatTab } from '../../../../../../shared/bots/bot-home-tab'
import { useBotHomeRuleApplies } from '@/lib/bot-host-status'
import { NativeChatSettingsButton } from '../../appearance/NativeChatSettingsButton'
import type { NativeChatStructuredViewProps } from '../../native-chat-view-types'
import type { NativeChatHandOff } from './use-native-chat-hand-off'
import { AgentStateDot, agentStateLabel } from '@/components/agent/status/AgentStateDot'
import { structuredAgentLabel } from '@/lib/agent-session/launch/structured-agent-session-launch-label'
import { chatPaneKey } from '../../../../../../shared/agent-session/view/structured-agent-session-projection'
import { useStructuredAgentSessionHostExecution } from '../../session/status/structured-agent-session-status-hooks'
import { useStructuredAgentSessionHostPlace } from '../ownership/use-structured-agent-session-host-label'
import { getIndexedWorktreeById } from '@/store/slices/worktrees/listing/worktree-catalog-index'
import {
  selectFolderWorkspaces,
  selectWorktreesByRepo
} from '@/store/workspaces/catalog/workspace-record-fields'
import { resolveWorktreeDisplayName } from '@/lib/workspace/display/worktree-default-display-name'
import { folderWorkspaceToWorktree } from '../../../../../../shared/folder-workspaces/folder-workspace-worktree'
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { parseWorkspaceKey } from '../../../../../../shared/workspace/identity/workspace-scope'

const HEADER_STYLE: React.CSSProperties & Record<'--mio-pane-title-bg', string> = {
  '--mio-pane-title-bg': 'var(--chat-canvas)'
}

const LOCAL_RUNTIME_TARGET: RuntimeClientTarget = { kind: 'local' }

export type NativeChatHeaderHandOff = { open: () => void; disabled: boolean }

export function NativeChatPaneHeader({
  tabId,
  worktreeId,
  groupId,
  nativeChat,
  focused,
  colorScheme,
  handOff,
  target
}: {
  tabId: string
  worktreeId: string
  groupId: string
  nativeChat: NativeChatTabSession
  focused: boolean
  colorScheme: React.CSSProperties['colorScheme']
  handOff?: NativeChatHeaderHandOff
  target?: RuntimeClientTarget
}): React.JSX.Element {
  const t = useTranslate()
  const actions = useStructuredChatPaneActions(tabId, worktreeId, groupId)
  const runtimeTarget = target ?? LOCAL_RUNTIME_TARGET
  const hostExecution = useStructuredAgentSessionHostExecution(nativeChat.sessionId, runtimeTarget)
  const hostPlace = useStructuredAgentSessionHostPlace(runtimeTarget)
  const sessionStatus = useAppStore(
    (state) => state.agentStatusByPaneKey.get(chatPaneKey(nativeChat.sessionId)) ?? null
  )
  const workspaceLabel = useAppStore((state) => {
    const worktree = getIndexedWorktreeById(selectWorktreesByRepo(state), worktreeId)
    if (worktree) {
      return resolveWorktreeDisplayName(worktree) || worktreeId
    }
    const scope = parseWorkspaceKey(worktreeId)
    const folderWorkspaceId = scope?.type === 'folder' ? scope.folderWorkspaceId : worktreeId
    const folder = selectFolderWorkspaces(state)?.find((entry) => entry.id === folderWorkspaceId)
    return folder ? resolveWorktreeDisplayName(folderWorkspaceToWorktree(folder)) : worktreeId
  })
  const tabHostId = useAppStore(
    (state) =>
      state.unifiedTabsByWorktree[worktreeId]?.find((entry) => entry.id === tabId)?.executionHostId
  )
  const bot = useBotForWorkspace(worktreeId, tabHostId)
  // A bot's chats stay native chats.
  const onBotPage = bot !== null
  const homeRule = useBotHomeRuleApplies(bot)
  const hostedChat = useAppStore((state) => {
    const tab = state.unifiedTabsByWorktree[worktreeId]?.find((entry) => entry.id === tabId)
    return Boolean(
      state.workspaceSessionReady &&
      tab &&
      tab.entityId === nativeChat.sessionId &&
      isHostedBotChatTab(tab, bot)
    )
  })
  const documentDark = useDocumentDarkTheme()
  const light = colorScheme ? colorScheme === 'light' : !documentDark
  const split = t('components.native-chat.splitRight', 'Split Right')
  const splitShortcutCombos = useShortcutKeyComboDetails('terminal.splitRight')
  const agentLabel = nativeChat.agent ? structuredAgentLabel(nativeChat.agent) : null
  const statusLabel = hostExecution.stopping
    ? t('components.native-chat.status.stopping', 'Stopping…')
    : hostExecution.phase === 'starting'
      ? t('components.native-chat.writeNotice.agentStarting', 'The agent is still starting.')
      : sessionStatus?.state === 'working'
        ? t('components.native-chat.status.working', 'Working…')
        : sessionStatus
          ? agentStateLabel(sessionStatus.state, t)
          : null
  const sessionLabel = nativeChat.sessionId.slice(0, 8)
  const sessionDescription = `${t(
    'components.native-chat.contextMenu.mioSessionIdTooltip',
    "Mio's ID for this chat, separate from the agent CLI's own session ID. Agents use it to refer to each other through Mio."
  )}: ${nativeChat.sessionId}`
  const contextDescription = [
    agentLabel,
    workspaceLabel,
    hostPlace,
    statusLabel,
    sessionDescription
  ]
    .filter((value): value is string => value !== null)
    .join(' · ')
  const handOffLabel = t(
    'components.agentSessionContinuation.handOffToAnotherAgent',
    'Hand off to agent'
  )
  const homeBot = hostedChat && homeRule && bot?.chatSessionId === nativeChat.sessionId ? bot : null
  return (
    <div
      className="pane-title-bar z-20"
      data-chromeless=""
      data-active-pane={focused ? '' : undefined}
      data-pane-title-surface={light ? 'light' : 'dark'}
      style={HEADER_STYLE}
    >
      {homeBot ? <BotHomeBanner bot={homeBot} /> : null}
      <div
        role="group"
        aria-label={
          contextDescription || t('components.native-chat.transcriptLabel', 'Conversation')
        }
        data-native-chat-context=""
        className="flex min-w-0 flex-1 flex-col justify-center gap-0.5 px-2 text-2xs leading-tight text-chat-foreground-faint"
      >
        <div className="flex min-w-0 items-center gap-1.5">
          {sessionStatus ? (
            <AgentStateDot state={sessionStatus.state} size="sm" title={null} />
          ) : null}
          {agentLabel ? (
            <span
              className="min-w-0 truncate font-medium text-chat-foreground-strong"
              title={agentLabel}
            >
              {agentLabel}
            </span>
          ) : null}
          {agentLabel ? <span aria-hidden>·</span> : null}
          <span className="min-w-0 truncate" title={workspaceLabel}>
            {workspaceLabel}
          </span>
          <span aria-hidden>·</span>
          <span className="min-w-0 truncate" title={hostPlace}>
            {hostPlace}
          </span>
        </div>
        <div className="flex min-w-0 items-center gap-1.5 text-3xs text-chat-foreground-faint">
          {statusLabel ? (
            <span role="status" aria-live="polite" className="truncate">
              {statusLabel}
            </span>
          ) : null}
          {statusLabel ? <span aria-hidden>·</span> : null}
          <span
            className="min-w-0 truncate font-mono"
            title={sessionDescription}
            aria-label={sessionDescription}
          >
            {sessionLabel}
          </span>
        </div>
      </div>
      <div className="pane-title-actions ml-auto flex shrink-0 items-center gap-0">
        {handOff && focused ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="pane-title"
                size="icon-xs"
                aria-label={handOffLabel}
                disabled={handOff.disabled}
                onClick={(event) => {
                  event.stopPropagation()
                  handOff.open()
                }}
              >
                <MessageSquarePlus className="size-3" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom" sideOffset={4}>
              {handOffLabel}
            </TooltipContent>
          </Tooltip>
        ) : null}
        {!onBotPage && nativeChat.agent && agentForksConversations(nativeChat.agent) ? (
          <NativeChatResumeInCliButton
            tabId={tabId}
            worktreeId={worktreeId}
            nativeChat={nativeChat}
          />
        ) : null}
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="pane-title"
              size="icon-xs"
              aria-label={split}
              data-contextual-tour-target={focused ? 'chat-pane-split-target' : undefined}
              onClick={(event) => {
                event.stopPropagation()
                actions.onSplitRight()
              }}
            >
              <SquareSplitVertical className="size-3" />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom" sideOffset={4}>
            <span className="inline-flex items-center gap-1.5">
              <span>
                {split}
                {splitShortcutCombos.length > 0 ? ': ' : null}
              </span>
              {splitShortcutCombos.map((shortcut, index) => (
                <Fragment key={JSON.stringify([shortcut.keys, shortcut.doubleTap])}>
                  {index > 0 ? <span>{', '}</span> : null}
                  <ShortcutKeyCombo
                    keys={shortcut.keys}
                    doubleTap={shortcut.doubleTap}
                    className="gap-0.5"
                    keyCapClassName="min-w-0 border-background/30 bg-background/10 px-1 py-0 text-3xs text-background shadow-none"
                    separatorClassName="mx-0 text-3xs text-background/70"
                  />
                </Fragment>
              ))}
            </span>
          </TooltipContent>
        </Tooltip>
        <NativeChatSettingsButton />
      </div>
    </div>
  )
}

export function nativeChatPaneHeader(
  view: Pick<
    NativeChatStructuredViewProps,
    | 'tabId'
    | 'groupId'
    | 'sessionId'
    | 'agent'
    | 'isVisible'
    | 'isFocusedGroup'
    | 'contextMenuActions'
    | 'target'
  >,
  worktreeId: string | null,
  colorScheme: React.CSSProperties['colorScheme'],
  handOff?: NativeChatHandOff
): React.JSX.Element | null {
  return view.isVisible && worktreeId && view.groupId && !view.contextMenuActions ? (
    <NativeChatPaneHeader
      tabId={view.tabId}
      worktreeId={worktreeId}
      groupId={view.groupId}
      nativeChat={{ sessionId: view.sessionId, agent: view.agent }}
      target={view.target}
      focused={view.isFocusedGroup}
      colorScheme={colorScheme}
      handOff={
        handOff?.available
          ? { open: handOff.open, disabled: handOff.preparing || handOff.dialog !== null }
          : undefined
      }
    />
  ) : null
}
