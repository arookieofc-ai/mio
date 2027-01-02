import type { OnDesktopEvent } from '../../desktop-contracts'
/** window.api.browser members behind a page's mute state and its paired-viewer mirror. */
export type BrowserPageAudioApi = {
  setPageAudioMuted: (args: { browserPageId: string; muted: boolean }) => Promise<boolean>
  onAudioStateChanged: OnDesktopEvent<{ browserPageId: string; audible: boolean }>
  /** A paired viewer muted or unmuted one of this window's pages; absent where no pairing writes it. */
  onAudioMutedChanged?: OnDesktopEvent<{ browserPageId: string; muted: boolean }>
}
