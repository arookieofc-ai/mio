import type { NotificationPermissionState } from '../notifications/delivery-policy/notification-permissions'

export type NotificationSettingsOperations = {
  permission(request?: boolean): Promise<NotificationPermissionState>
  preference(enabled?: boolean): Promise<{ enabled: boolean }>
  openSettings(): Promise<unknown>
}
