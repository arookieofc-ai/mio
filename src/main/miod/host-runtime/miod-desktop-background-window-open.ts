// The local desktop background-open lane: miod has no window of its own, so it forwards
// `desktop.openWindowInBackground` to the Tauri shell over the inherited launcher pipe.
import { setBackgroundWindowOpener } from '../../window/activation/background-window-open'

export const MIO_DESKTOP_OPEN_WINDOW_IN_BACKGROUND_FRAME = 'mio_desktop_open_window_in_background'

type OpenWindowInBackgroundFrame = {
  type: typeof MIO_DESKTOP_OPEN_WINDOW_IN_BACKGROUND_FRAME
}

export function installMiodDesktopBackgroundWindowOpener(): () => void {
  const opener = (): boolean => {
    if (!process.connected || typeof process.send !== 'function') {
      return false
    }
    const frame: OpenWindowInBackgroundFrame = {
      type: MIO_DESKTOP_OPEN_WINDOW_IN_BACKGROUND_FRAME
    }
    try {
      return process.send(frame) === true
    } catch {
      return false
    }
  }
  setBackgroundWindowOpener(opener)
  return () => {
    setBackgroundWindowOpener(null)
  }
}
