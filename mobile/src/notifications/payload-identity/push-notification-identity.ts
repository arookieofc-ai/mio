export type PushNotificationIdentity = {
  notificationId: string
  notificationEpoch: string
  notificationSeq: number
}

export function readPushNotificationIdentity(value: unknown): PushNotificationIdentity | null {
  if (
    !value ||
    typeof value !== 'object' ||
    !('notificationId' in value) ||
    !('notificationEpoch' in value) ||
    !('notificationSeq' in value)
  ) {
    return null
  }
  return typeof value.notificationId === 'string' &&
    value.notificationId.length > 0 &&
    value.notificationId.length <= 2048 &&
    typeof value.notificationEpoch === 'string' &&
    value.notificationEpoch.length > 0 &&
    value.notificationEpoch.length <= 128 &&
    typeof value.notificationSeq === 'number' &&
    Number.isSafeInteger(value.notificationSeq) &&
    value.notificationSeq >= 0
    ? {
        notificationId: value.notificationId,
        notificationEpoch: value.notificationEpoch,
        notificationSeq: value.notificationSeq
      }
    : null
}
