import { expect, it } from 'vitest'
import { useAppStore } from '@/store'
import {
  isWorkspacePanelCurrent,
  useWorkspacePanel,
  type WorkspacePanelRequest
} from './workspace-panel-state'

it('rejects a terminal request after the panel moves to a new pairing revision', () => {
  const previousAppState = useAppStore.getState()
  const previousPanelState = useWorkspacePanel.getState()
  const first: WorkspacePanelRequest = {
    worktreeId: 'workspace-panel-test',
    hostId: 'local',
    pairingRevision: 3,
    view: 'terminal'
  }
  const next: WorkspacePanelRequest = { ...first, pairingRevision: 4 }

  try {
    useAppStore.setState({
      activeView: 'terminal',
      activeWorktreeId: first.worktreeId,
      activeWorkspaceExecutionHostId: first.hostId,
      activePendingCreationId: null,
      pendingWorktreeCreations: {}
    })
    useWorkspacePanel.setState({ request: first })
    expect(isWorkspacePanelCurrent(first)).toBe(true)

    useWorkspacePanel.setState({ request: next })
    expect(isWorkspacePanelCurrent(first)).toBe(false)
  } finally {
    useAppStore.setState({
      activeView: previousAppState.activeView,
      activeWorktreeId: previousAppState.activeWorktreeId,
      activeWorkspaceExecutionHostId: previousAppState.activeWorkspaceExecutionHostId,
      activePendingCreationId: previousAppState.activePendingCreationId,
      pendingWorktreeCreations: previousAppState.pendingWorktreeCreations
    })
    useWorkspacePanel.setState(previousPanelState)
  }
})
