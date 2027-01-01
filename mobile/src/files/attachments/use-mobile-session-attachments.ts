import { useEffect } from 'react'
import { AppState, type AppStateStatus } from 'react-native'
import { useClipboardReader } from '../../platform/clipboard/clipboard'
import { triggerSelection, triggerError } from '../../platform/haptics/haptics'
import { resolveMobileImageAttachmentAgent } from './mobile-image-paste-agent'
import { useMobileNewTabAgentOptions } from '../../session/agent-launch/use-mobile-new-tab-agent-options'
import { useMobileSessionImageAttachments } from './use-mobile-session-image-attachments'
import { useMobileNativeChatStructuredComposer } from '../../session/native-chat/composer/commands/use-mobile-native-chat-structured-composer'
import {
  isMobileNativeChatAgentConfirmed,
  resolveMobileNativeChatSessionId
} from '../../session/native-chat/conversation/mobile-native-chat-eligibility'
import { useMobileAttachmentInputLeaseGate } from './use-mobile-attachment-input-lease-gate'
import { useMobileTerminalPaste } from '../../terminal/session/input-controls/use-mobile-terminal-paste'
import type { MobileSessionAccessorySelectionModel } from '../../terminal/session/accessory-keys/use-mobile-session-accessory-selection'

export function useMobileSessionAttachments(scope: MobileSessionAccessorySelectionModel) {
  const {
    client,
    connState,
    selectModeActive,
    setCanPaste,
    terminalRefs,
    activeHandleRef,
    nativeChatSendError,
    nativeChatController,
    activeSessionTab
  } = scope
  const clipboardContents = useClipboardReader().contents
  const agent = resolveMobileImageAttachmentAgent(
    activeSessionTab,
    nativeChatController.nativeChatAgent
  )
  const delivery = {
    client,
    agent,
    activeHandle: scope.activeHandle,
    activeHandleRef,
    canSend: scope.canSend,
    deviceTokenRef: scope.deviceTokenRef,
    getActiveWorktreeConnectionId: scope.getActiveWorktreeConnectionId,
    onError: triggerError,
    onSuccess: triggerSelection,
    showToast: scope.showToast
  }
  const inputLease = {
    flushPendingLiveInputBeforeExternalSend: scope.flushPendingLiveInputBeforeExternalSend,
    connStateRef: scope.connStateRef,
    activeSessionTabTypeRef: scope.activeSessionTabTypeRef
  }
  const handlePaste = useMobileTerminalPaste({
    ...delivery,
    ...inputLease,
    sendTerminalUserInput: scope.sendTerminalUserInput,
    sendTerminalUserInputChunks: scope.sendTerminalUserInputChunks,
    clientRef: scope.clientRef,
    ptyModesRef: scope.ptyModesRef,
    refreshCanPaste: scope.refreshCanPaste
  })

  const flushPendingLiveInputBeforeAttachmentSend = useMobileAttachmentInputLeaseGate({
    ...inputLease,
    activeHandleRef,
    nativeChatInputLeaseReadyRef: scope.nativeChatInputLeaseReadyRef,
    showToast: scope.showToast
  })

  const structuredNativeChat = activeSessionTab?.type === 'agent-session'
  const nativeChatSessionId = resolveMobileNativeChatSessionId(activeSessionTab)
  // Terminal attachments paste immediately; native chat defers composer chips until submit.
  const attachments = useMobileSessionImageAttachments({
    ...delivery,
    activeTabId: activeSessionTab?.id ?? null,
    activeTabIdRef: scope.activeSessionTabIdRef,
    connState,
    nativeChatScopeKey: scope.nativeChatScopeKey,
    nativeChatInputLeaseReady: scope.nativeChatInputLeaseReady,
    nativeChatAgentConfirmed: isMobileNativeChatAgentConfirmed(activeSessionTab),
    beforeTerminalSend: flushPendingLiveInputBeforeAttachmentSend,
    nativeChatBaseSend: nativeChatController.handleNativeChatSendWithOutcome,
    structuredNativeChat,
    nativeChatSessionId,
    readSeededLaunchDraft: nativeChatController.readSeededLaunchDraft,
    onNativeChatSendError: nativeChatSendError.show
  })
  const nativeChatStructuredComposer = useMobileNativeChatStructuredComposer({
    structured: structuredNativeChat,
    sessionCommands: nativeChatController.nativeChatSessionCommands,
    acceptsFiles: scope.agentSessionHostSupport?.phoneAttachments === true,
    conversationCommands:
      nativeChatController.nativeChatSessionOptions?.controller.conversationCommands,
    compactInstructions:
      nativeChatController.nativeChatSessionOptions?.controller.compactInstructions,
    files: attachments.nativeChatFiles,
    threadGoal: nativeChatController.nativeChatThreadGoal,
    mcpPanel: nativeChatController.nativeChatMcpPanel,
    accountUsage: nativeChatController.nativeChatAccountUsage,
    accountPicker: nativeChatController.nativeChatAccountPicker,
    onCommandNotice: nativeChatSendError.show
  })

  useEffect(() => {
    let mounted = true
    const refresh = () => {
      void clipboardContents().then(({ text, image }) => {
        if (mounted) {
          setCanPaste(text || image)
        }
      })
    }
    refresh()
    const sub = AppState.addEventListener('change', (s: AppStateStatus) => {
      if (s === 'active') {
        refresh()
      } else if (selectModeActive && activeHandleRef.current) {
        terminalRefs.current.get(activeHandleRef.current)?.cancelSelect()
      }
    })
    return () => {
      mounted = false
      sub.remove()
    }
  }, [clipboardContents, selectModeActive, setCanPaste])

  const createTabAgents = useMobileNewTabAgentOptions({
    client,
    connState,
    hostId: scope.hostId,
    hostCapabilities: scope.hostCapabilities,
    worktreeId: scope.worktreeId,
    open: scope.showCreateTabDrawer || scope.pendingDiffNotesDelivery !== null,
    // After the session's own first reads, so the list is ready by the first "+" tap.
    prefetch: scope.terminalsLoaded
  })
  return {
    createTabAgentLoadState: createTabAgents.loadState,
    createTabAgentOptions: createTabAgents.options,
    createTabAgentSurfaceChoice: createTabAgents.surfaceChoice,
    handlePaste,
    flushPendingLiveInputBeforeAttachmentSend,
    attachImage: attachments.attachImage,
    cancelPendingInlineAttachment: attachments.cancelPendingInlineAttachment,
    isAttaching: attachments.isAttaching,
    isAttachmentBusy: attachments.isAttachmentBusy,
    nativeChatImages: attachments.nativeChatImages,
    nativeChatStructuredComposer
  }
}

export type MobileSessionAttachmentsModel = MobileSessionAccessorySelectionModel &
  ReturnType<typeof useMobileSessionAttachments>
