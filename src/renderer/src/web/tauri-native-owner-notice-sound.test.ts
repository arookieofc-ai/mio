import { describe, expect, it } from 'vitest'
import { resolveOwnerNoticeSound } from './tauri-native-owner-notice-sound'

// macOS banners are silent unless the app asks for the OS tone; the decision must keep a chosen
// sound out of a banner that can't be muted, so banner tone and in-app playback never overlap.
describe('resolveOwnerNoticeSound', () => {
  it('restores the OS tone on macOS only for the system sound', () => {
    expect(resolveOwnerNoticeSound(undefined, true, 'granted')).toEqual({
      bannerSound: 'NSUserNotificationDefaultSoundName'
    })
    expect(resolveOwnerNoticeSound({ id: 'system', volume: 80 }, true, 'granted')).toEqual({
      bannerSound: 'NSUserNotificationDefaultSoundName'
    })
    expect(resolveOwnerNoticeSound({ id: 'system', volume: 80 }, false, 'granted')).toEqual({})
  })

  it('mutes nothing for the silent sound', () => {
    expect(resolveOwnerNoticeSound({ id: 'none', volume: 80 }, true, 'granted')).toEqual({})
  })

  it('plays a chosen sound in-app only on granted macOS, muting its banner', () => {
    expect(resolveOwnerNoticeSound({ id: 'bong', volume: 40 }, true, 'granted')).toEqual({
      play: { id: 'bong', volume: 40 }
    })
    expect(
      resolveOwnerNoticeSound({ id: 'custom', volume: 40, path: '/a/b.mp3' }, true, 'granted')
    ).toEqual({ play: { path: '/a/b.mp3', volume: 40 } })
  })

  it('keeps the OS tone when the banner cannot be muted reliably', () => {
    expect(resolveOwnerNoticeSound({ id: 'bong', volume: 40 }, true, 'denied')).toEqual({
      bannerSound: 'NSUserNotificationDefaultSoundName'
    })
    expect(resolveOwnerNoticeSound({ id: 'bong', volume: 40 }, true, 'default')).toEqual({
      bannerSound: 'NSUserNotificationDefaultSoundName'
    })
  })
})
