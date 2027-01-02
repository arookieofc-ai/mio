import AsyncStorage from '@react-native-async-storage/async-storage'
import { Platform } from 'react-native'
import type { MobilePushFilter } from '../../../../src/shared/notifications/mobile-push-contract'

const KEY = 'mio:notificationDeliveryPreferences'
export type NotificationDeliveryPreferences = {
  onlyWhenDesktopAway: boolean
  onlyWhenAgentNeedsInput: boolean
  sound: boolean
  suppressWhileViewing: boolean
}

export const DEFAULT_NOTIFICATION_DELIVERY: NotificationDeliveryPreferences = {
  onlyWhenDesktopAway: true,
  onlyWhenAgentNeedsInput: false,
  sound: true,
  suppressWhileViewing: true
}

export async function loadNotificationDeliveryPreferences(): Promise<NotificationDeliveryPreferences> {
  try {
    const raw = await AsyncStorage.getItem(KEY)
    if (!raw) {
      return { ...DEFAULT_NOTIFICATION_DELIVERY }
    }
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') {
      return { ...DEFAULT_NOTIFICATION_DELIVERY }
    }
    const stored = new Map<string, unknown>(Object.entries(parsed))
    const readBool = (key: keyof NotificationDeliveryPreferences): boolean => {
      const value = stored.get(key)
      return typeof value === 'boolean' ? value : DEFAULT_NOTIFICATION_DELIVERY[key]
    }
    return {
      onlyWhenDesktopAway: readBool('onlyWhenDesktopAway'),
      onlyWhenAgentNeedsInput: readBool('onlyWhenAgentNeedsInput'),
      sound: readBool('sound'),
      suppressWhileViewing: readBool('suppressWhileViewing')
    }
  } catch {
    return { ...DEFAULT_NOTIFICATION_DELIVERY }
  }
}

export async function saveNotificationDeliveryPreferences(
  value: NotificationDeliveryPreferences
): Promise<void> {
  await AsyncStorage.setItem(KEY, JSON.stringify(value))
}

export function notificationPreferencesFilter(
  value: NotificationDeliveryPreferences
): MobilePushFilter {
  return {
    onlyWhenDesktopAway: value.onlyWhenDesktopAway,
    onlyWhenAgentNeedsInput: value.onlyWhenAgentNeedsInput,
    sound: value.sound,
    // Only iOS shows a count on the icon; an older app never lowered or cleared one, so it never asks.
    badge: Platform.OS === 'ios'
  }
}
