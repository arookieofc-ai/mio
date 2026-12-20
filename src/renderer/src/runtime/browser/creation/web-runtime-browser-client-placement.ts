import { useAppStore } from '../../../store/index'

/** Local proof that this desktop asked for the page here, snapshot rebuilds keep it, a server never sets it. */
export function markDesktopPlacedClientPage(environmentId: string, remotePageId: string): void {
  const state = useAppStore.getState()
  for (const [pageId, handle] of Object.entries(state.remoteBrowserPageHandlesByPageId)) {
    if (handle.environmentId === environmentId && handle.remotePageId === remotePageId) {
      if (!handle.placedHere && handle.placement?.kind === 'client') {
        state.setRemoteBrowserPageHandle(pageId, { ...handle, placedHere: true })
      }
      return
    }
  }
}
