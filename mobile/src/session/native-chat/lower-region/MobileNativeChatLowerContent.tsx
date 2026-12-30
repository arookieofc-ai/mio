import type { ComponentProps, ReactNode } from 'react'
import { View } from 'react-native'
import type { MobileNativeChatViewComponentProps } from '../MobileNativeChatView'
import { MobileNativeChatDraftComposer } from '../composer/MobileNativeChatDraftComposer'
import type { MobileNativeChatComposerTray } from '../composer/menus/use-mobile-native-chat-composer-tray'
import type { MobileNativeChatOfflineQueue } from '../composer/delivery/use-mobile-native-chat-offline-sends'
import { MobileNativeChatInputLockStatus } from '../composer/field/MobileNativeChatInputLockStatus'
import { MobileNativeChatPromptCard } from '../input/prompts/MobileNativeChatPromptCard'
import { MobileNativeChatPromptStrip } from '../input/prompts/MobileNativeChatPromptStrip'
import { MobileNativeChatOfflineQueue as MobileNativeChatOfflineQueueView } from '../input/queued-messages/MobileNativeChatOfflineQueue'
import { MobileNativeChatSendErrorBanner } from '../status/MobileNativeChatSendErrorBanner'
import { useThemedStyles } from '../../../theme/themed-styles'
import { stylesSheet } from '../mobile-native-chat-view-styles'
import { MobileNativeChatQueueAbovePromptContext } from './mobile-native-chat-lower-region-context'

type PromptStripProps = ComponentProps<typeof MobileNativeChatPromptStrip>
type DraftComposerProps = ComponentProps<typeof MobileNativeChatDraftComposer>

type MobileNativeChatLowerContentProps = {
  viewProps: MobileNativeChatViewComponentProps
  trayContent: ReactNode
  inputRef: MobileNativeChatComposerTray['composerInputRef']
  tray: MobileNativeChatComposerTray
  handleSend: DraftComposerProps['onSend']
  offlineQueue: MobileNativeChatOfflineQueue
  composerPlaceholder: string
  promptShown: boolean
  promptOwnsInput: boolean
  expandedPromptOwnsSend: boolean
  workerApprovalCard: ReactNode
  workerApprovalStrip: PromptStripProps['prompt']
}

export function MobileNativeChatLowerContent({
  viewProps,
  trayContent,
  inputRef,
  tray,
  handleSend,
  promptShown,
  offlineQueue,
  composerPlaceholder,
  promptOwnsInput,
  expandedPromptOwnsSend,
  workerApprovalCard,
  workerApprovalStrip
}: MobileNativeChatLowerContentProps): React.JSX.Element {
  const styles = useThemedStyles(stylesSheet)
  const {
    ask,
    askKey,
    askPending,
    askRequiresTerminal = false,
    askSendSource,
    askStartedAt,
    collapsedPrompt,
    contextUsage = null,
    composerScopeKey,
    dictationMode,
    draftKey,
    filePaths,
    fileReference,
    getComposerEditGeneration,
    getSendCompletionGeneration,
    hostOutage = null,
    isAttaching,
    micActive,
    micProcessing,
    micStarting,
    onAnswerAsk,
    onAnswerInTerminal,
    onAnswerQuestion,
    onAttachImage,
    onCancelAsk,
    onCancelPrompt,
    onCollapseAsk,
    onCollapsePrompt,
    onComposerTextChange,
    onDismissAsk,
    onDismissSendError,
    onMicPress,
    onMicPressIn,
    onMicPressOut,
    onNeedFiles,
    onNeedSkills,
    onPasteImages,
    onRemoveAttachment,
    onRespondPermission,
    onStop,
    permission,
    promptKey,
    question,
    sendFollowUp,
    sendSurfaceId,
    sessionId = null,
    sessionOptions,
    skillDiscovery,
    structuredActivityUi = false,
    structuredComposer: structured = null,
    turnIndicator,
    agent,
    agentWorking,
    attachments,
    sendErrorMessage,
    keyboardInset = 0
  } = viewProps
  const onCard = promptOwnsInput && !collapsedPrompt && !onDismissSendError
  const [notice, banner] = onCard ? [sendErrorMessage, null] : [null, sendErrorMessage]
  const canStopNow = viewProps.canStop ?? agentWorking
  return (
    <>
      <MobileNativeChatPromptStrip prompt={collapsedPrompt ?? workerApprovalStrip} />
      <MobileNativeChatInputLockStatus
        lockReason={offlineQueue.lockReason}
        waitingText={composerPlaceholder}
        hostOutage={hostOutage}
      />
      <MobileNativeChatSendErrorBanner message={banner} onDismiss={onDismissSendError} />
      <MobileNativeChatQueueAbovePromptContext value={promptShown}>
        {trayContent}
        <MobileNativeChatOfflineQueueView queue={offlineQueue} />
      </MobileNativeChatQueueAbovePromptContext>
      {workerApprovalCard}
      <MobileNativeChatPromptCard
        key={promptKey ?? undefined}
        answering={promptOwnsInput && keyboardInset > 0}
        {...{ askPending, askSendSource, ask, askKey, askStartedAt }}
        {...{ sendSurfaceId, sessionId, onDismissAsk, onAnswerAsk }}
        {...{ onCancelAsk, onCancelPrompt, onCollapseAsk }}
        requiresTerminal={askRequiresTerminal}
        {...{ permission, onRespondPermission, question, onAnswerQuestion, onCollapsePrompt }}
        {...{ onAnswerInTerminal, collapsedPrompt, notice }}
      />
      <View style={promptOwnsInput ? styles.hidden : undefined}>
        <MobileNativeChatDraftComposer
          draftScopeKey={composerScopeKey}
          structured={structuredActivityUi ? structured : null}
          draftKey={draftKey}
          onChangeText={onComposerTextChange}
          onSend={handleSend}
          sendSurfaceId={sendSurfaceId}
          {...{ getSendCompletionGeneration, getComposerEditGeneration, inputRef, sendFollowUp }}
          steerHead={tray.steerHead}
          {...{ agent, sessionOptions, contextUsage }}
          {...{ onAttachImage, onPasteImages, attachments, onRemoveAttachment }}
          {...{ isAttaching, onMicPress, micActive, micStarting, micProcessing }}
          {...{ dictationMode, onMicPressIn, onMicPressOut }}
          {...offlineQueue.composerLock}
          sendDisabled={expandedPromptOwnsSend}
          placeholder={composerPlaceholder}
          {...{ filePaths, onNeedFiles, fileReference, skillDiscovery, onNeedSkills }}
          stop={canStopNow ? { onStop, held: turnIndicator?.stopRequestInFlight === true } : null}
        />
      </View>
    </>
  )
}
