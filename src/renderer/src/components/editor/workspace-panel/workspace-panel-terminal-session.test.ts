import { expect, it } from 'vitest'
import {
  applyWorkspacePanelTerminalSessionTransition,
  clearWorkspacePanelTerminalSession,
  workspacePanelTerminalKey,
  type WorkspacePanelTerminalSession
} from './workspace-panel-terminal-session'

it('keeps terminal sessions separated by pairing revision', () => {
  const base = { worktreeId: 'worktree-1', hostId: 'local' as const }

  expect(workspacePanelTerminalKey({ ...base, pairingRevision: 3 })).not.toBe(
    workspacePanelTerminalKey({ ...base, pairingRevision: 4 })
  )
})

it('transitions terminal lifecycle states and ignores stale pty exits', () => {
  const key = 'workspace-panel-terminal'
  let sessions: Record<string, WorkspacePanelTerminalSession> = {}

  sessions = applyWorkspacePanelTerminalSessionTransition(sessions, key, {
    status: 'starting'
  })
  expect(sessions[key]).toEqual({ status: 'starting' })

  sessions = applyWorkspacePanelTerminalSessionTransition(sessions, key, {
    status: 'created',
    ptyId: 'pty-current',
    paneKey: ''
  })
  expect(sessions[key]).toMatchObject({ status: 'created', ptyId: 'pty-current' })

  expect(clearWorkspacePanelTerminalSession(sessions, key, 'pty-old')).toBe(sessions)
  expect(sessions[key]).toMatchObject({ status: 'created', ptyId: 'pty-current' })

  sessions = clearWorkspacePanelTerminalSession(sessions, key, 'pty-current')
  expect(sessions[key]).toBeUndefined()

  sessions = applyWorkspacePanelTerminalSessionTransition(sessions, key, {
    status: 'failed'
  })
  expect(sessions[key]).toEqual({ status: 'failed' })
})
