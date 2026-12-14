// Receives the local miod's owner notices from the Tauri shell and shows them in this WebView:
// the runtime host has no windows of its own, and the pairing pipe reaches exactly this desktop.
import { listenNative, invokeNative, invokePlugin, isTauriNativeHost } from './tauri-native-host'
import { getBrowserPlatform } from './preload-api/web-storage'
import {
  isOwnerNoticePayload,
  resolveOwnerNoticeSound,
  type OwnerNoticeSoundDecision
} from './tauri-native-owner-notice-sound'
import { notificationIdToNumber, pathToFileUrl } from './tauri-native-notifications-api'
import type { OwnerNoticeSound } from '../../../shared/notifications/notification-settings-types'
import { isRecord } from '../../../shared/validation/is-record'

import beepSoundUrl from '../../../../resources/notification-sounds/beep.mp3?url'
import blipSoundUrl from '../../../../resources/notification-sounds/blip.mp3?url'
import blopSoundUrl from '../../../../resources/notification-sounds/blop.mp3?url'
import bongSoundUrl from '../../../../resources/notification-sounds/bong.mp3?url'
import clackSoundUrl from '../../../../resources/notification-sounds/clack.mp3?url'
import dingSoundUrl from '../../../../resources/notification-sounds/ding.mp3?url'
import sonarSoundUrl from '../../../../resources/notification-sounds/sonar.mp3?url'
import thumpSoundUrl from '../../../../resources/notification-sounds/thump.mp3?url'
import twoToneSoundUrl from '../../../../resources/notification-sounds/two-tone.mp3?url'

const EVENT_DESKTOP_OWNER_NOTICE = 'mio:desktop-owner-notice'

const BUILT_IN_SOUND_URLS: Partial<Record<OwnerNoticeSound['id'], string>> = {
  'two-tone': twoToneSoundUrl,
  bong: bongSoundUrl,
  thump: thumpSoundUrl,
  blip: blipSoundUrl,
  sonar: sonarSoundUrl,
  blop: blopSoundUrl,
  ding: dingSoundUrl,
  clack: clackSoundUrl,
  beep: beepSoundUrl
}

async function playOwnerNoticeSound(
  input: NonNullable<OwnerNoticeSoundDecision['play']>
): Promise<void> {
  let url: string | null = null
  if (input.path) {
    // Reuse the native gate so a custom sound obeys the same type/size/absolute-path checks.
    const resolved = await invokeNative<{ ok: boolean; path: string | null }>(
      'mio_notification_sound_path',
      { args: { path: input.path } }
    ).catch(() => ({ ok: false, path: null }))
    if (resolved.ok && resolved.path) {
      url = pathToFileUrl(resolved.path)
    }
  } else if (input.id) {
    url = BUILT_IN_SOUND_URLS[input.id] ?? null
  }
  if (!url) {
    return
  }
  try {
    const audio = new Audio(url)
    audio.volume = Math.min(1, Math.max(0, input.volume / 100))
    await audio.play()
  } catch {
    // Playback failure must never lose the banner itself.
  }
}

/** One listener per window; Tauri windows are single-page and this module is a singleton there. */
export function installTauriOwnerNoticeListener(): () => void {
  if (
    !isTauriNativeHost() ||
    window.__TAURI_INTERNALS__?.metadata?.currentWindow.label !== 'main'
  ) {
    return () => {}
  }
  return listenNative<unknown>(
    EVENT_DESKTOP_OWNER_NOTICE,
    (payload) => {
      if (!isOwnerNoticePayload(payload)) {
        return
      }
      void (async () => {
        if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
          await Notification.requestPermission()
        }
        const permission = typeof Notification === 'undefined' ? 'denied' : Notification.permission
        if (permission !== 'granted') {
          return
        }
        const sound = isOwnerNoticeSound(payload.sound) ? payload.sound : undefined
        const decision = resolveOwnerNoticeSound(
          sound,
          getBrowserPlatform() === 'darwin',
          permission
        )
        await invokePlugin('notification', 'notify', {
          options: {
            ...(payload.notificationId
              ? { id: notificationIdToNumber(payload.notificationId) }
              : {}),
            title: payload.title,
            body: payload.body,
            ...(decision.bannerSound ? { sound: decision.bannerSound } : {})
          }
        }).catch(() => {})
        if (decision.play) {
          await playOwnerNoticeSound(decision.play)
        }
      })().catch((error) => console.warn('[tauri] Failed to deliver owner notice', error))
    },
    { target: 'main' }
  )
}

function isOwnerNoticeSound(value: unknown): value is OwnerNoticeSound {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    (value.id === 'system' ||
      value.id === 'none' ||
      value.id === 'custom' ||
      Object.hasOwn(BUILT_IN_SOUND_URLS, value.id)) &&
    typeof value.volume === 'number' &&
    Number.isFinite(value.volume) &&
    (value.path === undefined || typeof value.path === 'string')
  )
}
