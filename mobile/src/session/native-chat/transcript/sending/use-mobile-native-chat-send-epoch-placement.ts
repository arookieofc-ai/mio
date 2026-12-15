import { useCallback, useMemo } from 'react'
import { nativeChatPendingSendPlacement } from '../../../../../../src/shared/native-chat/transcript/pending-sends/native-chat-pending-sends'
import type {
  MobileNativeChatPendingMessage,
  MobileNativeChatSendOrigin
} from './mobile-native-chat-pending-echo'

export function useMobileNativeChatSendEpochPlacement(args: {
  pending: MobileNativeChatPendingMessage[]
  workingEpoch: number | null | undefined
  captureSendOrigin: (text: string, sentAt?: number) => MobileNativeChatSendOrigin | null
}): {
  placedPending: MobileNativeChatPendingMessage[]
  captureTerminalSendOrigin: (text: string, sentAt?: number) => MobileNativeChatSendOrigin | null
} {
  const { pending, workingEpoch, captureSendOrigin } = args
  const placedPending = useMemo(
    () =>
      pending.map((entry) => ({
        ...entry,
        pendingSend: nativeChatPendingSendPlacement(entry, workingEpoch)
      })),
    [pending, workingEpoch]
  )
  const captureTerminalSendOrigin = useCallback(
    (text: string, sentAt?: number) => {
      const origin = captureSendOrigin(text, sentAt)
      return origin ? { ...origin, queuedDuringWorkingEpoch: workingEpoch } : null
    },
    [captureSendOrigin, workingEpoch]
  )
  return { placedPending, captureTerminalSendOrigin }
}
