import { mobileWaitingAgentMailRows } from './transcript/agent-messages/MobileWaitingAgentMailRows'
import { MobileBotFirstScreen, useMobileBotFirstScreen } from './MobileBotFirstScreen'
import { mobileNativeChatOtherBotCard } from './transcript/bot-cards/mobile-native-chat-bot-cards'
import type { NativeChatDirectiveBotCard } from '../../../../src/shared/native-chat/bot-cards/native-chat-bot-card-kind'
import type { MobileNativeChatViewProps } from './mobile-native-chat-view-props'
import { useMobileNativeChatItemNavigation } from './transcript/viewport/use-mobile-native-chat-item-navigation'
import { MobileStateView } from '../../components/feedback/MobileStateView'
import { useCallback, useContext, useMemo } from 'react'
import { MobileNativeChatBotIdentityContext } from './mobile-native-chat-bot-identity'
import { useMobileNativeChatDisclosures } from './transcript/viewport/mobile-native-chat-disclosure-store'
import { type NativeScrollEvent, type NativeSyntheticEvent, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useMobileTranslation } from '../../i18n/use-mobile-translation'
import { stylesSheet } from './mobile-native-chat-view-styles'
import { MobileNativeChatComposerMenuHost } from './composer/menus/MobileNativeChatComposerMenuHost'
import { MobileNativeChatEmptyStateView } from './transcript/viewport/MobileNativeChatEmptyStateView'
import { mobileNativeChatListFooter } from './transcript/viewport/mobile-native-chat-list-footer'
import { mobileNativeChatListHeader } from './transcript/viewport/mobile-native-chat-list-header'
import { mobileNativeChatEmptyState } from './transcript/projection/mobile-native-chat-render-data'
import { useMobileNativeChatTransientData } from './transcript/projection/use-mobile-native-chat-transient-data'
import { useMobileNativeChatRowKeys } from './transcript/projection/mobile-native-chat-row-keys'
import { useMobileNativeChatPinchGesture } from './transcript/viewport/mobile-native-chat-pinch-zoom'
import { useNativeChatTextSettings } from './preferences/native-chat-text-settings'
import { useMobileNativeChatTailFollow } from './transcript/viewport/use-mobile-native-chat-tail-follow'
import { useMobileNativeChatTurnDisclosure } from './transcript/turn-state/use-mobile-native-chat-turn-disclosure'
import { mobileNativeChatComposerPlaceholder } from './composer/field/use-mobile-native-chat-input-lease'
import { MobileNativeChatLiveLine } from './transcript/messages/MobileNativeChatLiveLine'
import { MobileNativeChatAwaitingInputRow } from './transcript/messages/MobileNativeChatAwaitingInputRow'
import { MobileNativeChatFloatingControls } from './lower-region/MobileNativeChatFloatingControls'
import { useMobileNativeChatWorkerApprovalSlot } from './input/prompts/MobileNativeChatWorkerApproval'
import { useMobileWorkerApprovalReceiptPlacement } from './transcript/messages/MobileNativeChatWorkerApprovalReceipts'
import type { MobileNativeChatMicProps } from './composer/dictation/MobileNativeChatComposerMic'
import { useMobileNativeChatPromptInputOwner } from './input/prompts/use-mobile-native-chat-prompt-input-owner'
import {
  NO_COMPOSER_TRAY,
  type ComposerTrayProps
} from './composer/menus/use-mobile-native-chat-composer-tray'
import { MobileNativeChatTranscriptSurface } from './transcript/MobileNativeChatTranscriptSurface'
import { useMobileNativeChatRowRenderer } from './transcript/projection/use-mobile-native-chat-row-renderer'
import { MobileNativeChatOpenFileContext } from './links/mobile-native-chat-open-file-context'
import { MobileNativeChatLowerRegion } from './lower-region/MobileNativeChatLowerRegion'
import { MobileNativeChatLowerContent } from './lower-region/MobileNativeChatLowerContent'
import { useMobileNativeChatOfflineQueue } from './composer/delivery/use-mobile-native-chat-offline-sends'
import { useThemedStyles } from '../../theme/themed-styles'

export type { MobileNativeChatInputLockReason } from './mobile-native-chat-view-props'

type Props = ComposerTrayProps & MobileNativeChatMicProps & MobileNativeChatViewProps
export type MobileNativeChatViewComponentProps = Props

export function MobileNativeChatView(props: Props): React.JSX.Element {
  const {
    itemNavigation,
    messages,
    folded,
    status,
    error,
    readFailedFinally = false,
    clearing = false,
    agent,
    sessionLive,
    agentWorking,
    awaitingInput = null,
    structuredActivityUi = false,
    turnIndicator = null,
    workingStartedAt,
    settledTurns,
    turnJournal = null,
    showsTurnDiffs = true,
    transcriptLoading = false,
    receipts = null,
    actionablePromptIds,
    streaming,
    hasMore,
    olderPages = 'idle',
    onLoadEarlier,
    onSend,
    sendSurfaceId,
    sessionId = null,
    pending,
    imagePreviewsByMessageId,
    draftKey,
    micActive,
    micProcessing,
    inputLockReason,
    sendErrorMessage,
    onClearSendError,
    onDismissSendError,
    ask,
    askRequiresTerminal = false,
    collapsedPrompt,
    question,
    permission,
    workerApprovals,
    composerTray: { content: trayContent, composerInputRef: inputRef, ...tray } = NO_COMPOSER_TRAY,
    onOpenFile,
    keyboardInset = 0
  } = props
  const styles = useThemedStyles(stylesSheet)
  const t = useMobileTranslation()
  const insets = useSafeAreaInsets()
  const bottomPad = keyboardInset > 0 ? keyboardInset + insets.bottom : insets.bottom
  const rootStyle = [styles.root, { paddingBottom: bottomPad }]
  const { fontScale, pinchGesture } = useMobileNativeChatPinchGesture()
  const { font, lineSpacing } = useNativeChatTextSettings()

  const data = useMobileNativeChatTransientData(
    { folded, streaming, pending, imagePreviewsByMessageId },
    sendSurfaceId
  )
  const tail = useMobileNativeChatTailFollow({
    hasItems: data.length > 0,
    scopeKey: sendSurfaceId,
    turnLive: agentWorking === true
  })
  const { jumpToTail, sendWithPin, recordScrollMetrics, scrollMayLoadEarlier } = tail

  // Lock only terminal-backed Send: it can answer an agent prompt, while drafting is harmless and structured sends queue.
  const promptShown = !collapsedPrompt && (ask ?? permission ?? question) != null
  const expandedPromptOwnsSend = !structuredActivityUi && promptShown
  const offlineQueue = useMobileNativeChatOfflineQueue({
    scope: draftKey,
    inputLockReason: inputLockReason ?? null,
    held: structuredActivityUi
      ? status !== 'ready'
      : (ask ?? permission ?? question ?? collapsedPrompt ?? awaitingInput) != null,
    send: onSend
  })
  const handleSend = useCallback(
    async (...send: Parameters<typeof onSend>): Promise<boolean> => {
      // Retire the previous notice before this action can report a new one.
      onClearSendError?.()
      return sendWithPin(() => offlineQueue.send(...send))
    },
    [offlineQueue.send, onClearSendError, sendWithPin]
  )

  // A bot card's answer: a card answer on hosts that take one, else typed.
  const sendFromCard = useMemo(() => ({ typed: handleSend, sessionId }), [handleSend, sessionId])
  const drawReplyCard = useCallback(
    (card: NativeChatDirectiveBotCard) =>
      mobileNativeChatOtherBotCard(card, {
        cardId: '',
        timestamp: null,
        fallback: '',
        fontScale
      }),
    [fontScale]
  )
  const loadEarlier = useCallback(() => onLoadEarlier?.(), [onLoadEarlier])
  // After failure require a tap; automatic near-top retries could spin forever.
  const loadEarlierNearTop = hasMore && olderPages === 'idle' ? loadEarlier : undefined

  const onScroll = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      const { contentOffset } = e.nativeEvent
      recordScrollMetrics(e.nativeEvent)
      // Only reader drags trigger native pagination; tail-pin offsets may also look near-top.
      if (contentOffset.y < 60 && scrollMayLoadEarlier()) {
        loadEarlierNearTop?.()
      }
    },
    [loadEarlierNearTop, scrollMayLoadEarlier, recordScrollMetrics]
  )

  const turnBot = useContext(MobileNativeChatBotIdentityContext)
  const drawsChangedFilesCard = showsTurnDiffs && turnBot === null
  const firstScreen = useMobileBotFirstScreen(
    messages,
    transcriptLoading ? null : turnJournal,
    agentWorking === true
  )
  const turns = useMobileNativeChatTurnDisclosure({
    messages: data,
    enabled: true,
    isWorking: agentWorking === true,
    workingStartedAt,
    settledTurns,
    turnJournal,
    thinking: turnIndicator?.thinking === true,
    activityText: turnIndicator?.activityText ?? null,
    stopping: turnIndicator?.stopping === true,
    lineYields: ask != null || permission != null || question != null,
    receipts,
    scopeKey: sendSurfaceId,
    showsTurnDiffs: drawsChangedFilesCard
  })

  const workerReceipts = useMobileWorkerApprovalReceiptPlacement(turns, workerApprovals?.receipts)
  const rowKeys = useMobileNativeChatRowKeys(folded, messages, sendSurfaceId, turns.presentation)
  const itemJump = useMobileNativeChatItemNavigation({
    navigation: itemNavigation,
    rows: turns.listMessages,
    rowKeys,
    ready: status === 'ready',
    hasMore,
    olderPages,
    loadEarlier,
    tail
  })
  const disclosures = useMobileNativeChatDisclosures(sendSurfaceId)
  const renderItem = useMobileNativeChatRowRenderer({
    scope: sendSurfaceId,
    rowKeyOf: rowKeys.keyOf,
    runOwners: rowKeys.runOwners,
    taskListPredecessors: turns.taskListPredecessors,
    fontScale,
    structuredActivityUi,
    turns,
    turnJournal,
    agent,
    receipts,
    actionablePromptIds
  })

  const liveStatus =
    awaitingInput === 'unshown' ? (
      <MobileNativeChatAwaitingInputRow subject={null} pending fontScale={fontScale} />
    ) : turns.liveLine ? (
      <MobileNativeChatLiveLine
        line={turns.liveLine}
        onToggleReasoning={turns.onToggleReasoning}
        {...{ agent, fontScale }}
      />
    ) : null

  const header = mobileNativeChatListHeader(hasMore, olderPages, loadEarlier, styles)
  // Changing text size, face or spacing relays out every row, so preserve the page’s reading anchor.
  const layoutKey = `${fontScale}:${font}:${lineSpacing}`
  const mailRows = mobileWaitingAgentMailRows(tray.waitingAgentMail, fontScale, tail.viewport)
  const footer = mobileNativeChatListFooter(liveStatus, turns.waitingRows, renderItem, mailRows)
  const emptyState = mobileNativeChatEmptyState(status, agent, t, error, sessionLive, clearing)

  const composerPlaceholder = mobileNativeChatComposerPlaceholder(
    offlineQueue.lockReason,
    t,
    turnIndicator?.afterStop
  )
  const workerApproval = useMobileNativeChatWorkerApprovalSlot(
    workerApprovals,
    (ask ?? permission ?? question ?? collapsedPrompt) != null,
    onDismissSendError ? null : sendErrorMessage
  )
  const promptOwnsInput = useMobileNativeChatPromptInputOwner(
    {
      // A collapsed structured question still holds the input: the agent waits on that answer alone.
      promptShown: promptShown || !!collapsedPrompt?.holdsInput || workerApproval.card !== null,
      ask,
      askRequiresTerminal,
      permission,
      micActive,
      micProcessing
    },
    inputRef
  )
  const emptyStateView = emptyState ? <MobileNativeChatEmptyStateView copy={emptyState} /> : null

  // The queue sits above a shown prompt card in a closed box, rather than tucking into the composer.
  const lowerContent = (
    <MobileNativeChatLowerContent
      viewProps={props}
      trayContent={trayContent}
      inputRef={inputRef}
      tray={tray}
      handleSend={handleSend}
      offlineQueue={offlineQueue}
      composerPlaceholder={composerPlaceholder}
      promptShown={promptShown}
      promptOwnsInput={promptOwnsInput}
      expandedPromptOwnsSend={expandedPromptOwnsSend}
      workerApprovalCard={workerApproval.card}
      workerApprovalStrip={workerApproval.strip}
    />
  )

  if (readFailedFinally && emptyStateView) {
    return <View style={rootStyle}>{emptyStateView}</View>
  }

  return (
    <MobileNativeChatOpenFileContext value={onOpenFile}>
      <MobileNativeChatComposerMenuHost testID="native-chat-view" style={rootStyle}>
        {status === 'loading' && messages.length === 0 ? (
          <MobileStateView
            loading
            title={t('session.nativeChatView.loading', 'Loading conversation…')}
          />
        ) : firstScreen ? (
          <MobileBotFirstScreen firstScreen={firstScreen} after={mailRows} />
        ) : (
          <>
            <MobileNativeChatTranscriptSurface
              disclosures={disclosures}
              sendFromCard={sendFromCard}
              drawReplyCard={drawReplyCard}
              workerReceipts={workerReceipts}
              drawsChangedFilesCard={drawsChangedFilesCard}
              runPlacements={rowKeys.runPlacements}
              rowList={{
                tail,
                rowKeys,
                renderItem,
                footer,
                emptyStateView,
                onScroll,
                layoutKey,
                header,
                hasHeader: hasMore === true,
                onNearTop: loadEarlierNearTop,
                itemJump,
                rows: turns.listMessages,
                runs: turns.presentation.workRuns.heads,
                roots: disclosures.roots,
                contentContainerStyle: styles.listContent,
                pinchGesture,
                drawsChangedFilesCard
              }}
            />
            <MobileNativeChatFloatingControls
              canvasFades
              showJumpToTail={tail.showJumpToTail}
              onJumpToTail={jumpToTail}
            />
          </>
        )}
        <MobileNativeChatLowerRegion scopeKey={sendSurfaceId} composerPresent={!promptOwnsInput}>
          {lowerContent}
        </MobileNativeChatLowerRegion>
      </MobileNativeChatComposerMenuHost>
    </MobileNativeChatOpenFileContext>
  )
}
