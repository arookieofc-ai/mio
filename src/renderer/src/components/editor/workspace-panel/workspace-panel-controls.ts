import { useSyncExternalStore } from 'react'
import type { LucideIcon } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { getActiveExecutionHostIdForWorktree } from '@/lib/workspace/ownership/unified-tab-host-ownership'
import { onRuntimeEnvironmentRevisionsPublished } from '@/runtime/rpc/environment-revisions/runtime-environment-revision'
import { useAppStore } from '@/store'
import {
  hideWorkspacePanel,
  showWorkspacePanel,
  useWorkspacePanel,
  workspacePanelRegistration
} from './workspace-panel-state'
import {
  WORKSPACE_PANEL_ICONS,
  WORKSPACE_PANEL_VIEW_IDS,
  getWorkspacePanelLabel,
  type WorkspacePanelView
} from './workspace-panel-views'

export function useWorkspacePanelControls() {
  const t = useTranslate()
  const worktreeId = useAppStore((s) => s.activeWorktreeId)
  const hostId = useAppStore(
    (s) => s.activeWorktreeId && getActiveExecutionHostIdForWorktree(s, s.activeWorktreeId)
  )
  const registration = useSyncExternalStore(onRuntimeEnvironmentRevisionsPublished, () =>
    workspacePanelRegistration(hostId || undefined)
  )
  const request = useWorkspacePanel((s) => s.request)
  const current =
    worktreeId &&
    hostId &&
    request?.worktreeId === worktreeId &&
    request.hostId === hostId &&
    request.pairingRegistration === registration
      ? request
      : null
  const views: readonly { id: WorkspacePanelView; label: string; icon: LucideIcon }[] =
    worktreeId && hostId
      ? WORKSPACE_PANEL_VIEW_IDS.map((id) => ({
          id,
          label: getWorkspacePanelLabel(id, t),
          icon: WORKSPACE_PANEL_ICONS[id]
        }))
      : []
  function toggle(view: WorkspacePanelView): void {
    if (current?.view === view) {
      hideWorkspacePanel(current)
    } else if (worktreeId && hostId) {
      showWorkspacePanel(view, worktreeId, hostId)
    }
  }
  return { views, current, toggle, regionId: 'workspace-bottom-panel' }
}
