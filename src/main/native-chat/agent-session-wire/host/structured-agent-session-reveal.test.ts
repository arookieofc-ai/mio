import { describe, expect, it } from 'vitest'
import type { AgentSessionConversationView } from '../../../../shared/agent-session/lifecycle/leases/agent-session-conversation-view'
import { revealStructuredAgentSession } from './structured-agent-session-reveal'

function fakeRecord(
  sessionId: string,
  location: AgentSessionConversationView['location'],
  provider = 'codex'
): AgentSessionConversationView {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: revealStructuredAgentSession reads only location and provider.
  return { sessionId, location, provider } as unknown as AgentSessionConversationView
}

describe('revealStructuredAgentSession', () => {
  it('normalizes legacy local Windows drive backslash workspaceId to forward slashes', async () => {
    const record = fakeRecord('sess-codex-1', {
      executionHostId: 'local',
      wslDistro: null,
      workspaceId: 'repo-1::D:\\code\\orca',
      workspaceKind: 'git-worktree'
    })
    const result = await revealStructuredAgentSession(
      { store: { getConversation: () => record } },
      'sess-codex-1',
      async () => {}
    )
    expect(result).toEqual({
      sessionId: 'sess-codex-1',
      workspaceId: 'repo-1::D:/code/orca',
      agent: 'codex',
      readable: true
    })
  })

  it('preserves remote SSH, folder, and WSL UNC workspaceIds verbatim', async () => {
    const cases: { id: string; location: AgentSessionConversationView['location'] }[] = [
      {
        id: 'sess-ssh',
        location: {
          executionHostId: 'ssh:win-box',
          wslDistro: null,
          workspaceId: 'repo-1::D:\\code\\orca',
          workspaceKind: 'git-worktree'
        }
      },
      {
        id: 'sess-folder',
        location: {
          executionHostId: 'local',
          wslDistro: null,
          workspaceId: 'folder:folder-123',
          workspaceKind: 'folder'
        }
      },
      {
        id: 'sess-wsl-unc',
        location: {
          executionHostId: 'local',
          wslDistro: 'Ubuntu',
          workspaceId: 'repo-1::\\\\wsl.localhost\\Ubuntu\\home\\dev\\orca',
          workspaceKind: 'git-worktree'
        }
      }
    ]
    for (const testCase of cases) {
      const record = fakeRecord(testCase.id, testCase.location)
      const result = await revealStructuredAgentSession(
        { store: { getConversation: () => record } },
        testCase.id,
        async () => {}
      )
      expect(result.workspaceId).toBe(testCase.location.workspaceId)
    }
  })
})
