import { create } from 'zustand'
import { getActiveExecutionHostIdForWorktree } from '@/lib/workspace/ownership/unified-tab-host-ownership'
import { selectWorktreeCreationSurfaceShown } from '@/lib/workspace/creation/worktree-creation-surface'
import {
  getRuntimeEnvironmentRegistration,
  type RuntimeEnvironmentRegistration
} from '@/runtime/rpc/environment-revisions/runtime-environment-revision'
import { useAppStore } from '@/store'
import {
  parseExecutionHostId,
  type ExecutionHostId
} from '../../../../../shared/execution-host/execution-host'
import type { WorkspacePanelView } from './workspace-panel-views'

export type { WorkspacePanelView }
export type WorkspacePanelRequest = {
  worktreeId: string
  hostId: ExecutionHostId
  pairingRevision?: number
  pairingRegistration?: RuntimeEnvironmentRegistration
  view: WorkspacePanelView
  taskRun?: string
}
export const useWorkspacePanel = create<{ request: WorkspacePanelRequest | null }>(() => ({
  request: null
}))

export function canShowWorkspacePanel(
  worktreeId: string,
  hostId: ExecutionHostId,
  state = useAppStore.getState()
) {
  return (
    state.activeView === 'terminal' &&
    !selectWorktreeCreationSurfaceShown(state) &&
    getActiveExecutionHostIdForWorktree(state, worktreeId) === hostId
  )
}

export function workspacePanelRegistration(hostId: ExecutionHostId | undefined) {
  const host = hostId && parseExecutionHostId(hostId)
  return host?.kind === 'runtime'
    ? getRuntimeEnvironmentRegistration(host.environmentId)
    : undefined
}

export function isWorkspacePanelCurrent(request: WorkspacePanelRequest) {
  return (
    useWorkspacePanel.getState().request === request &&
    canShowWorkspacePanel(request.worktreeId, request.hostId) &&
    workspacePanelRegistration(request.hostId) === request.pairingRegistration
  )
}

export function showWorkspacePanel(
  view: WorkspacePanelView,
  worktreeId: string,
  hostId: ExecutionHostId,
  taskRun?: string
) {
  if (!canShowWorkspacePanel(worktreeId, hostId)) {
    return false
  }
  const previous = useWorkspacePanel.getState().request
  const pairingRegistration = workspacePanelRegistration(hostId)
  const pairingRevision = pairingRegistration?.revision
  if (
    previous?.worktreeId === worktreeId &&
    previous.hostId === hostId &&
    previous.view === view &&
    previous.taskRun === taskRun &&
    previous.pairingRegistration === pairingRegistration
  ) {
    return true
  }
  useWorkspacePanel.setState({
    request: { view, worktreeId, hostId, pairingRevision, pairingRegistration, taskRun }
  })
  return true
}
export function hideWorkspacePanel(request: WorkspacePanelRequest) {
  if (useWorkspacePanel.getState().request === request) {
    useWorkspacePanel.setState({ request: null })
  }
}
