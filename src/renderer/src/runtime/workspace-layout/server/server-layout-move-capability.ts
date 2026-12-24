import { lastVerifiedRuntimeStatus } from '../../../../../shared/remote-runtime/host-status/runtime-host-status'
import { LAYOUT_MOVE_PANE_TO_TAB_CAPABILITY } from '../../../../../shared/workspace-layout/published-layout/layout-intents-capability'
import { runtimeStatusSubscriptionsFor } from '@/store/slices/runtime-status/views/runtime-status-subscriptions'

type StatusStore = Parameters<typeof runtimeStatusSubscriptionsFor>[0]

/** Older servers refuse movePaneToTab, so only an advertised capability routes pane moves between tabs. */
export function serverMovesPanesToTabs(store: StatusStore, environmentId: string): boolean {
  return (
    lastVerifiedRuntimeStatus(
      runtimeStatusSubscriptionsFor(store).readStatuses().get(environmentId)
    )?.capabilities?.includes(LAYOUT_MOVE_PANE_TO_TAB_CAPABILITY) === true
  )
}
