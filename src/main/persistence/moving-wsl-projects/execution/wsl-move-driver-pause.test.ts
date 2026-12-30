import { describe, expect, it } from 'vitest'
import { pauseWslMoveScope } from './wsl-move-driver-pause'

const stuck = 'repo-1::/home/me/src/app/.claude/worktrees/old'

describe('pauseWslMoveScope', () => {
  // The refusal names what stayed awake, since the console is not visible in a packaged build.
  it('names the workspace Sleep left awake in the refusal', async () => {
    const result = await pauseWslMoveScope(
      {
        gateInputs: async () => ({ panes: [], runningAutomationRunIds: [], activeDispatchIds: [] }),
        listPanes: () => [],
        quiesce: {
          sleepWorkspaces: async () => ({ failedWorktreeIds: [stuck] }),
          livePtyIds: () => [],
          // The first Sleep runs before the snapshot; it never captures hints or proves exit.
          captureRestoreHints: () => Promise.reject(new Error('not used by the first Sleep')),
          proveExited: () => Promise.reject(new Error('not used by the first Sleep')),
          wait: async () => {}
        }
      },
      { workspaceIds: [stuck, 'repo-1::/home/me/src/app'], workspaceKeys: new Set() }
    )
    expect(result).toMatchObject({
      outcome: 'refused',
      code: 'wsl_move_pause_failed',
      reasons: [expect.stringContaining('/home/me/src/app/.claude/worktrees/old')]
    })
  })

  it('refuses instead of sleeping a terminal the gate never saw', async () => {
    const panes = [{ paneKey: 'tab-1:leaf-1', sessionId: 's-1' }]
    const result = await pauseWslMoveScope(
      {
        gateInputs: async () => ({ panes: [], runningAutomationRunIds: [], activeDispatchIds: [] }),
        listPanes: () => panes,
        quiesce: {
          sleepWorkspaces: async () => ({ failedWorktreeIds: [] }),
          livePtyIds: () => [],
          captureRestoreHints: () => Promise.reject(new Error('not used by the first Sleep')),
          proveExited: () => Promise.reject(new Error('not used by the first Sleep')),
          wait: async () => {}
        }
      },
      { workspaceIds: ['repo-1::/home/me/src/app'], workspaceKeys: new Set() }
    )
    expect(result).toMatchObject({ panes })
  })
})
