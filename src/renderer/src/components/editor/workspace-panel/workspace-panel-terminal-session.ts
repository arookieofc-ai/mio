import type { WorkspacePanelRequest } from './workspace-panel-state'

export type WorkspacePanelTerminalSession =
  | { status: 'starting' | 'failed' }
  | {
      status: 'created'
      ptyId: string
      paneKey: string
      sourceTabId?: string
      shellOverride?: string
    }

export type WorkspacePanelTerminalSessionTransition =
  | { status: 'starting' | 'failed' }
  | {
      status: 'created'
      ptyId: string
      paneKey: string
      sourceTabId?: string
      shellOverride?: string
    }
  | { status: 'pty-gone'; ptyId: string }

export function workspacePanelTerminalKey(
  request: Pick<WorkspacePanelRequest, 'worktreeId' | 'hostId' | 'pairingRevision'>
): string {
  return JSON.stringify([request.worktreeId, request.hostId, request.pairingRevision])
}

export function transitionWorkspacePanelTerminalSession(
  current: WorkspacePanelTerminalSession | undefined,
  transition: WorkspacePanelTerminalSessionTransition
): WorkspacePanelTerminalSession | undefined {
  if (transition.status !== 'pty-gone') {
    return transition
  }
  return current?.status === 'created' && current.ptyId === transition.ptyId ? undefined : current
}

export function setWorkspacePanelTerminalSession(
  sessions: Readonly<Record<string, WorkspacePanelTerminalSession>>,
  key: string,
  session: WorkspacePanelTerminalSession
): Record<string, WorkspacePanelTerminalSession> {
  return { ...sessions, [key]: session }
}

export function clearWorkspacePanelTerminalSession(
  sessions: Record<string, WorkspacePanelTerminalSession>,
  key: string,
  ptyId: string
): Record<string, WorkspacePanelTerminalSession> {
  const current = sessions[key]
  const next = transitionWorkspacePanelTerminalSession(current, { status: 'pty-gone', ptyId })
  if (next === current) {
    return sessions
  }
  const updated = { ...sessions }
  delete updated[key]
  return updated
}

export function applyWorkspacePanelTerminalSessionTransition(
  sessions: Record<string, WorkspacePanelTerminalSession>,
  key: string,
  transition: WorkspacePanelTerminalSessionTransition
): Record<string, WorkspacePanelTerminalSession> {
  const current = sessions[key]
  const next = transitionWorkspacePanelTerminalSession(current, transition)
  if (next === current) {
    return sessions
  }
  if (!next) {
    const updated = { ...sessions }
    delete updated[key]
    return updated
  }
  return setWorkspacePanelTerminalSession(sessions, key, next)
}
