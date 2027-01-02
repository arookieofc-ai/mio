// Registered by the desktop host; standalone miod has no window to open and leaves it unset.
let openWindowInBackground: (() => boolean | void) | null = null

export function setBackgroundWindowOpener(opener: (() => boolean | void) | null): void {
  openWindowInBackground = opener
}

export function hasBackgroundWindowOpener(): boolean {
  return openWindowInBackground !== null
}

/** Shows Mio's window without taking the foreground; false when this host has no desktop. */
export function requestBackgroundWindowOpen(): boolean {
  if (!openWindowInBackground) {
    return false
  }
  return openWindowInBackground() !== false
}
