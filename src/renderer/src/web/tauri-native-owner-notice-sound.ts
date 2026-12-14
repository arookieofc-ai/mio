// Pure decision for a desktop owner notice's banner tone: macOS banners deliver no sound unless
// the app asks for one, so Settings' `system` restores the OS tone while chosen sounds play in-app.
import type { OwnerNoticeSound } from '../../../shared/notifications/notification-settings-types'
import { isRecord } from '../../../shared/validation/is-record'

export type OwnerNoticeSoundDecision = {
  /** macOS system sound name when the banner itself should ring; empty means silent. */
  bannerSound?: string
  /** What the WebView must play itself; undefined means nothing more to play. */
  play?: { path?: string; id?: OwnerNoticeSound['id']; volume: number }
}

const MACOS_DEFAULT_SOUND = 'NSUserNotificationDefaultSoundName'

export function resolveOwnerNoticeSound(
  sound: OwnerNoticeSound | undefined,
  isMacOs: boolean,
  permission: 'granted' | 'denied' | 'default'
): OwnerNoticeSoundDecision {
  const id = sound?.id ?? 'system'
  const volume = typeof sound?.volume === 'number' ? sound.volume : 100
  if (id === 'none') {
    return {}
  }
  if (id === 'system') {
    // macOS treats an unset sound name as silent; other platforms keep their own tone.
    return isMacOs ? { bannerSound: MACOS_DEFAULT_SOUND } : {}
  }
  if (!isMacOs || permission !== 'granted') {
    // Windows/Linux and undecided or denied banners can't be muted reliably, so they keep the OS tone.
    return isMacOs ? { bannerSound: MACOS_DEFAULT_SOUND } : {}
  }
  const play: NonNullable<OwnerNoticeSoundDecision['play']> = { volume }
  if (sound?.id === 'custom') {
    if (sound.path) {
      play.path = sound.path
    }
  } else if (sound?.id) {
    play.id = sound.id
  }
  return { play }
}

export function isOwnerNoticePayload(value: unknown): value is {
  title: string
  body: string
  notificationId?: string
  sound?: unknown
} {
  return (
    isRecord(value) &&
    typeof value.title === 'string' &&
    typeof value.body === 'string' &&
    (value.notificationId === undefined || typeof value.notificationId === 'string')
  )
}
