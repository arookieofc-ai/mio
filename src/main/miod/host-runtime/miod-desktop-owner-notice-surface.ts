// The local desktop owner-notice lane: miod has no window of its own, so it forwards banners to the
// Tauri shell over the inherited launcher pipe; the supervisor and Rust shell relay them verbatim.
import type { RuntimeDesktopSurface } from '../../runtime/construction/runtime-desktop-surface'
import {
  getRuntimeDesktopSurface,
  setRuntimeDesktopSurface
} from '../../runtime/construction/runtime-desktop-surface'

export const MIO_DESKTOP_OWNER_NOTICE_FRAME = 'mio_desktop_owner_notice'

type OwnerNoticeFrame = {
  type: typeof MIO_DESKTOP_OWNER_NOTICE_FRAME
  notice: Parameters<RuntimeDesktopSurface['showNotification']>[0]
}

export function installMiodDesktopOwnerNoticeSurface(): void {
  setRuntimeDesktopSurface({
    ...getRuntimeDesktopSurface(),
    showNotification: (input) => {
      if (!process.connected || typeof process.send !== 'function') {
        return false
      }
      const frame: OwnerNoticeFrame = { type: MIO_DESKTOP_OWNER_NOTICE_FRAME, notice: input }
      try {
        return process.send(frame) === true
      } catch {
        return false
      }
    }
  })
}
