import { useMobileImageAttachment } from './use-mobile-image-attachment'
import {
  useMobileNativeChatImageAttachments,
  type MobileNativeChatImageAttachments
} from '../../session/native-chat/composer/attachments/use-mobile-native-chat-image-attachments'
import {
  useMobileNativeChatFileAttachments,
  type MobileNativeChatFileAttachments
} from '../../session/native-chat/composer/attachments/use-mobile-native-chat-file-attachments'

type Args = Omit<Parameters<typeof useMobileImageAttachment>[0], 'beforeTerminalSend'> & {
  readonly nativeChatScopeKey: string | null
  readonly nativeChatInputLeaseReady: boolean
  /** False when only memory names the agent: the pane may be a bare shell, so images never send. */
  readonly nativeChatAgentConfirmed: boolean
  readonly beforeTerminalSend: (terminal: string) => Promise<boolean>
  // Preserve unknown delivery for stale-input healing and share the image action’s deadline with its text send.
  readonly nativeChatBaseSend: Parameters<typeof useMobileNativeChatImageAttachments>[0]['baseSend']
  readonly structuredNativeChat: boolean
  readonly nativeChatSessionId: string | null
  // Size the leading clear from parked launch context so earlier multiline draft text cannot join images.
  readonly readSeededLaunchDraft: () => string | null
  readonly onNativeChatSendError: (message: string) => void
}

// Share upload wiring across immediate terminal paste, deferred chat chips and host-owned structured files.
export function useMobileSessionImageAttachments(args: Args): ReturnType<
  typeof useMobileImageAttachment
> & {
  nativeChatImages: MobileNativeChatImageAttachments
  nativeChatFiles: MobileNativeChatFileAttachments
} {
  const terminalAttachments = useMobileImageAttachment(args)
  const { client, connState, nativeChatScopeKey, structuredNativeChat, showToast } = args
  const nativeChatFiles = useMobileNativeChatFileAttachments({
    client,
    sessionId: structuredNativeChat ? args.nativeChatSessionId : null,
    scopeKey: nativeChatScopeKey,
    enabled: structuredNativeChat && connState === 'connected',
    showToast
  })
  const nativeChatImages = useMobileNativeChatImageAttachments({
    client,
    agent: args.agent,
    activeHandleRef: args.activeHandleRef,
    deviceTokenRef: args.deviceTokenRef,
    getActiveWorktreeConnectionId: args.getActiveWorktreeConnectionId,
    connState,
    scopeKey: nativeChatScopeKey,
    enabled: structuredNativeChat
      ? connState === 'connected'
      : args.nativeChatInputLeaseReady && args.nativeChatAgentConfirmed,
    structuredNativeChat,
    files: nativeChatFiles.files,
    onFilesSent: nativeChatFiles.removeFiles,
    showToast,
    onSendError: args.onNativeChatSendError,
    baseSend: args.nativeChatBaseSend,
    readSeededLaunchDraft: args.readSeededLaunchDraft,
    onAttachSuccess: args.onSuccess,
    onError: args.onError
  })
  return { ...terminalAttachments, nativeChatImages, nativeChatFiles }
}
