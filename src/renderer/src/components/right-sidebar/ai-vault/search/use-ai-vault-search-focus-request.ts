import { useEffect, useEffectEvent } from 'react'
import {
  listHiddenByRailPage,
  showWorkspaceListThen
} from '@/components/app-rail/app-rail-navigation'
import { useAppStore } from '@/store/index'

/** Consume and clear Settings’ focus request once so remounts preserve the user’s position. */
export function useAiVaultSearchFocusRequest(onRequest: () => void): void {
  const requested = useAppStore((state) => state.aiVaultSearchFocusRequested)
  const hidden = useAppStore(listHiddenByRailPage)
  const clearRequest = useAppStore((state) => state.clearAiVaultSearchFocusRequest)
  const runRequest = useEffectEvent(onRequest)

  useEffect(() => {
    if (!requested) {
      return
    }
    if (hidden) {
      showWorkspaceListThen(useAppStore)
      return
    }
    runRequest()
    clearRequest()
  }, [clearRequest, hidden, requested])
}
