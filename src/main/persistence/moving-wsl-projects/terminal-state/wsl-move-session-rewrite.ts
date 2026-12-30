/**
 * The saved session as a WSL move's manifest signs it: the desktop's focus and its local PTY
 * bindings name nothing on the host, so the signed payload drops them even when the collector
 * already has. Focus follows the move through the cutover journal, and the host starts its own
 * terminals.
 */
import type { WorkspaceSessionState } from '../../../../shared/workspace-session/workspace-session-state-types'

/** This desktop's focus, which names nothing on the host: the host keeps its own. */
export function withoutDesktopFocus(session: WorkspaceSessionState): WorkspaceSessionState {
  const { activeWorkspaceKey: _key, activeWorkspaceExecutionHostId: _host, ...rest } = session
  return { ...rest, activeRepoId: null, activeWorktreeId: null, activeTabId: null }
}

/** Every local PTY binding (item 36): the host starts its own terminals. `generation` counts this window's remounts. */
export function withoutPtyBindings(session: WorkspaceSessionState): WorkspaceSessionState {
  const {
    remoteSessionIdsByTabId: _remoteSessions,
    desktopRelayOwnerByTabId: _relayOwners,
    desktopRelayAdoptionVersion: _relayAdoption,
    terminalPtyIncarnationsByPaneKey: _incarnations,
    ...rest
  } = session
  return {
    ...rest,
    tabsByWorktree: Object.fromEntries(
      Object.entries(session.tabsByWorktree).map(([owner, tabs]) => [
        owner,
        tabs.map(({ generation: _remounts, ...tab }) => ({ ...tab, ptyId: null }))
      ])
    ),
    terminalLayoutsByTabId: Object.fromEntries(
      Object.entries(session.terminalLayoutsByTabId).map(([tabId, layout]) => {
        const { ptyIdsByLeafId: _ptyIds, ...unbound } = layout
        return [tabId, unbound]
      })
    )
  }
}
