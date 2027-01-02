import { useEffect } from 'react'
import { useAppStore } from '@/store'

async function deletePrompts(profileId: string): Promise<void> {
  try {
    const { deleteHiddenPrompts } = await import('./prompt-history')
    await deleteHiddenPrompts(profileId)
  } catch (error) {
    console.warn('[prompt-history] opt-out failed', error)
  }
}

/** Mounted with the app: the settings file can turn history off while no launch panel is open. */
export function usePromptHistoryOptOut(): void {
  const profileId = useAppStore((state) => state.activeMioProfileId)
  const off = useAppStore((state) => state.settings?.nativeChatPromptHistory === false)
  useEffect(() => {
    if (off && profileId) {
      void deletePrompts(profileId)
    }
  }, [off, profileId])
}
