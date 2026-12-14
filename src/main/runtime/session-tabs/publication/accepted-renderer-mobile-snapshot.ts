import {
  HEADLESS_RUNTIME_WINDOW_ID,
  type RuntimeMobileSessionTabsPublication,
  type RuntimeMobileSessionTabsSnapshot
} from '../../../../shared/remote-runtime/session-graph/runtime-session-contracts'
import { getMobileSessionSnapshotTabIdentityKeys } from '../../session-lifecycle/projection/mobile-session-tab-merge'
import type { SessionTitlePublisher } from './session-title-publisher'

export type AcceptedRendererMobileSnapshot = {
  publicationEpoch: string
  rendererVersion: number
  rendererTabCount: number
  rendererTabIdentityKeys: ReadonlySet<string>
  titlePublisher?: SessionTitlePublisher
} & Pick<RuntimeMobileSessionTabsSnapshot, 'worktreeInstanceId' | 'browserPageInventory'>

export function acceptedRendererMobileSnapshot(args: {
  snapshot: RuntimeMobileSessionTabsSnapshot
  fencedSnapshot: RuntimeMobileSessionTabsSnapshot
  windowId: number | null
  rendererGeneration?: string | null
  publishedSnapshots?: RuntimeMobileSessionTabsPublication[]
}): AcceptedRendererMobileSnapshot {
  const { snapshot, fencedSnapshot, windowId, rendererGeneration, publishedSnapshots } = args
  const accepted: AcceptedRendererMobileSnapshot = {
    publicationEpoch: snapshot.publicationEpoch,
    rendererVersion: snapshot.snapshotVersion,
    rendererTabCount: fencedSnapshot.tabs.length,
    rendererTabIdentityKeys: new Set(
      fencedSnapshot.tabs.flatMap((tab) => getMobileSessionSnapshotTabIdentityKeys(tab))
    )
  }
  if (snapshot.worktreeInstanceId !== undefined) {
    accepted.worktreeInstanceId = snapshot.worktreeInstanceId
  }
  if (snapshot.browserPageInventory !== undefined) {
    accepted.browserPageInventory = snapshot.browserPageInventory
  }
  if (
    windowId !== null &&
    windowId !== HEADLESS_RUNTIME_WINDOW_ID &&
    typeof rendererGeneration === 'string'
  ) {
    // The merged snapshot can contain terminals the window never published.
    const published = publishedSnapshots?.find((frame) => frame.worktree === snapshot.worktree)
    accepted.titlePublisher = {
      windowId,
      rendererGeneration,
      surfaceIds: new Set(
        published?.tabs.flatMap((tab) =>
          tab.type === 'terminal' && tab.resolvesSessionTitle ? [tab.id] : []
        ) ?? []
      )
    }
  }
  return accepted
}
