import type { WorkspaceSessionState } from '../../../../../shared/workspace-session/workspace-session-state-types'

/**
 * A WSL move hands the project to a Linux host: a tab's Windows shell choice and its pin to this
 * desktop cannot apply there, so the host starts its own shell.
 */
export function withoutWindowsShellChoices(session: WorkspaceSessionState): WorkspaceSessionState {
  return {
    ...session,
    tabsByWorktree: Object.fromEntries(
      Object.entries(session.tabsByWorktree).map(([owner, tabs]) => [
        owner,
        tabs.map(({ shellOverride: _shell, forceHostRuntime: _pinned, ...tab }) => tab)
      ])
    )
  }
}
