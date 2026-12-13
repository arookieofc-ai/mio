import { ensureDesktopNotificationChannel } from '../foreground-delivery/desktop-notification-channel'
import { getDevicePushToken, type MobilePushToken } from './push-token'

const TOKEN_TIMEOUT_MS = 8_000
let tokenPromise: Promise<MobilePushToken | null> | null = null

// A missing token is retried: APNs registration may still be in flight.
async function currentToken(): Promise<MobilePushToken | null> {
  await ensureDesktopNotificationChannel()
  if (!tokenPromise) {
    const pending: Promise<MobilePushToken | null> = getDevicePushToken().then((token) => {
      if (!token && tokenPromise === pending) {
        tokenPromise = null
      }
      return token
    })
    tokenPromise = pending
  }
  return tokenPromise
}

export function readRegistrationPushToken(): Promise<MobilePushToken | null> {
  let timer: ReturnType<typeof setTimeout> | undefined
  return Promise.race([
    currentToken(),
    new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), TOKEN_TIMEOUT_MS)
    })
  ]).finally(() => clearTimeout(timer))
}

export function cacheRegistrationPushToken(token: MobilePushToken): void {
  tokenPromise = Promise.resolve(token)
}
