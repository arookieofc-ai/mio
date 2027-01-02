import { createPermissionHook } from 'expo-modules-core'
import { useEffect } from 'react'
import { getMicrophonePermissionsAsync, requestMicrophonePermissionsAsync } from './core'
import { type ExpoTwoWayAudioEventMap, addExpoTwoWayAudioEventListener } from './events'

export const useMicrophonePermissions = createPermissionHook({
  getMethod: getMicrophonePermissionsAsync,
  requestMethod: requestMicrophonePermissionsAsync
})

// Stable listener identities avoid useSyncExternalStore resubscriptions on every render.

export function useExpoTwoWayAudioEventListener<K extends keyof ExpoTwoWayAudioEventMap>(
  eventName: K,
  listener: (ev: ExpoTwoWayAudioEventMap[K]) => void
) {
  useEffect(() => {
    const sub = addExpoTwoWayAudioEventListener(eventName, listener)
    return () => sub.remove()
  }, [eventName, listener])
}
