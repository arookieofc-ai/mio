import { desktopControlMethod } from '../method-by-permission'
import { requestBackgroundWindowOpen } from '../../../../window/activation/background-window-open'

export const DESKTOP_WINDOW_METHODS = [
  // `mio open` asks the running app instead of relaunching it, which would hand it the foreground.
  desktopControlMethod('desktop.openWindowInBackground', null, async () => ({
    requested: requestBackgroundWindowOpen()
  }))
]
