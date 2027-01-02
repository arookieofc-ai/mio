import { useEffect, useRef } from 'react'
import { useAppStore } from '@/store'

export function useClientHostedBrowserIntroTour(enabled: boolean): void {
  const persistedUIReady = useAppStore((s) => s.persistedUIReady)
  const recordFeatureInteraction = useAppStore((s) => s.recordFeatureInteraction)
  const recordedRef = useRef(false)
  useEffect(() => {
    if (!enabled || !persistedUIReady || recordedRef.current) {
      return
    }
    recordedRef.current = true
    void recordFeatureInteraction('client-hosted-browser')
  }, [enabled, persistedUIReady, recordFeatureInteraction])
}
