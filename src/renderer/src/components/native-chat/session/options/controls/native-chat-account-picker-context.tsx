import { createContext, useContext } from 'react'
import type { NativeChatAccountPickerState } from './use-native-chat-account-picker'

const NativeChatAccountPickerContext = createContext<NativeChatAccountPickerState | undefined>(
  undefined
)

export const NativeChatAccountPickerProvider = NativeChatAccountPickerContext.Provider

export function useNativeChatAccountPickerState(): NativeChatAccountPickerState | undefined {
  return useContext(NativeChatAccountPickerContext)
}
