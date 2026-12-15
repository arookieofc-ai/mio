import { useLayoutEffect, type MutableRefObject } from 'react'
import type { RpcClient } from '../../../../transport/rpc/rpc-client-contract'
import type { MobileNativeChatTab } from '../../conversation/mobile-native-chat-eligibility'
import { mobileNativeChatTabAppliedSessionOptions } from '../../conversation/mobile-native-chat-eligibility'
import type { useMobileNativeChatSessionLane } from '../../conversation/use-mobile-native-chat-session-lane'
import type { MobileNativeChatSendOutcome } from '../../composer/delivery/mobile-native-chat-send'
import { useMobileNativeChatSessionOptionController } from './use-mobile-native-chat-session-option-controller'
import type { MobileNativeChatSessionOptionPickersProps } from './MobileNativeChatSessionOptionPickers'

export function useMobileNativeChatActiveSessionOptions(args: {
  client: RpcClient | null
  activeChatStructured: boolean
  activeSessionTabId: string | null
  activeSessionTab: MobileNativeChatTab | null
  agent: string | null | undefined
  dispatchCommand: (text: string) => Promise<MobileNativeChatSendOutcome>
  hostId: string
  isTabChatView: (tabId: string) => boolean
  isWorking: boolean
  structured: ReturnType<typeof useMobileNativeChatSessionLane>['structuredSession']
  toggleTabChatView: (tabId: string) => void
  worktreeId: string
  recordSessionOptionCommandRef: MutableRefObject<(command: string) => void>
  appendComposerText: (text: string) => boolean
  appendComposerTextRef: MutableRefObject<(text: string) => boolean>
}): MobileNativeChatSessionOptionPickersProps | null {
  const { nativeChatSessionOptions, recordCommand } = useMobileNativeChatSessionOptionController({
    client: args.client,
    activeChatStructured: args.activeChatStructured,
    activeSessionTabId: args.activeSessionTabId,
    agent: args.agent ?? null,
    appliedSessionOptions: mobileNativeChatTabAppliedSessionOptions(
      args.activeSessionTab,
      args.agent
    ),
    dispatchCommand: args.dispatchCommand,
    hostId: args.hostId,
    isTabChatView: args.isTabChatView,
    isWorking: args.isWorking,
    reportedStatus: args.activeSessionTab?.agentStatus,
    structured: {
      optionPickerRequest: args.structured.optionPickerRequest,
      optionSurface: args.structured.optionSurface,
      conversationCommands: args.structured.conversationCommands,
      compactInstructions: args.structured.compactInstructions,
      snapshot: args.structured.optionSnapshot,
      pendingId: args.structured.pendingOptionId,
      appliesOnAttach: args.structured.appliesOnAttach,
      heldPick: args.structured.heldPick,
      setOption: args.structured.setStructuredOption,
      invokeAction: args.structured.invokeStructuredOption
    },
    toggleTabChatView: args.toggleTabChatView,
    worktreeId: args.worktreeId
  })
  useLayoutEffect(() => {
    args.recordSessionOptionCommandRef.current = recordCommand
    args.appendComposerTextRef.current = args.appendComposerText
  }, [
    args.appendComposerText,
    args.appendComposerTextRef,
    args.recordSessionOptionCommandRef,
    recordCommand
  ])
  return nativeChatSessionOptions
}
