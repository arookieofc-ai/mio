import { describe, expect, it } from 'vitest'
import type { WslMoveCutover } from '../../../../shared/wsl-move/wsl-move-cutover'
import { wslMoveCutoverFixture } from '../../__fixtures__/wsl-mover/wsl-move-cutover-fixture'
import type { WslMoveExitProof } from './wsl-move-exit-proof'
import type { WslMoveRestoreHintCapture } from '../terminal-state/wsl-move-restore-hints'
import type { WslMoveGateInputs } from './wsl-move-terminal-gate'
import { quiesceWslMove, sleepUntilPaused, type WslMoveQuiesceDeps } from './wsl-move-quiesce'

const CAPTURE: WslMoveRestoreHintCapture = {
  hints: [{ paneKey: 'tab-1:11111111-1111-4111-8111-111111111111', cwd: '/home/dev/repo-1' }],
  unreadablePaneKeys: [],
  noCwdPaneKeys: [],
  staleCwdPaneKeys: []
}

function fakeDeps(overrides: Partial<WslMoveQuiesceDeps> = {}) {
  const written: WslMoveCutover[] = []
  const removed: string[] = []
  const deps: WslMoveQuiesceDeps = {
    gateInputs: async () => ({ panes: [], runningAutomationRunIds: [], activeDispatchIds: [] }),
    sleepWorkspaces: async () => ({ failedWorktreeIds: [] }),
    livePtyIds: () => [],
    captureRestoreHints: async () => CAPTURE,
    proveExited: async (): Promise<WslMoveExitProof> => ({ verdict: 'exited' }),
    writeCutover: (cutover) => {
      written.push(cutover)
    },
    removeCutover: (migrationId) => {
      removed.push(migrationId)
    },
    now: () => new Date('2026-12-23T00:00:00.000Z'),
    wait: async () => {},
    ...overrides
  }
  return { deps, written, removed }
}

const SCOPE = {
  workspaceIds: ['repo-1::/home/dev/repo-1'],
  workspaceKeys: new Set(['repo-1::/home/dev/repo-1']),
  panes: [
    {
      paneKey: 'tab-1:11111111-1111-4111-8111-111111111111',
      sessionId: 'pty-1::repo-1::/home/dev/repo-1'
    }
  ]
}

describe('the WSL move quiesce state machine', () => {
  it('fences, sleeps and records a quiesced journal with the restore hints', async () => {
    const { deps, written } = fakeDeps()
    const result = await quiesceWslMove(wslMoveCutoverFixture('move-1'), SCOPE, deps)
    expect(result.outcome).toBe('quiesced')
    expect(written.map((cutover) => cutover.phase)).toEqual(['source-fenced', 'quiesced'])
    const quiesced = written.at(-1)!
    expect(quiesced.provenExitedSessionIds).toEqual(['pty-1::repo-1::/home/dev/repo-1'])
    expect(quiesced.terminalRestoreHints).toEqual(CAPTURE.hints)
    if (result.outcome === 'quiesced') {
      expect(result.restoreHints).toEqual(CAPTURE)
    }
  })

  it('refuses before fencing when the gate blocks', async () => {
    const inputs: WslMoveGateInputs = {
      panes: [{ paneKey: 'p', foreground: 'unverifiable', scrollbackBytes: 0 }],
      runningAutomationRunIds: [],
      activeDispatchIds: []
    }
    const { deps, written } = fakeDeps({ gateInputs: async () => inputs })
    const result = await quiesceWslMove(wslMoveCutoverFixture('move-1'), SCOPE, deps)
    expect(result).toMatchObject({
      outcome: 'refused',
      reason: 'terminals-blocked',
      fenceLifted: true
    })
    expect(written).toEqual([])
  })

  it('lifts the fence when the re-check under the fence blocks', async () => {
    let calls = 0
    const { deps, written, removed } = fakeDeps({
      gateInputs: async () => {
        calls += 1
        return calls === 1
          ? { panes: [], runningAutomationRunIds: [], activeDispatchIds: [] }
          : {
              panes: [{ paneKey: 'p', foreground: 'unverifiable', scrollbackBytes: 0 }],
              runningAutomationRunIds: [],
              activeDispatchIds: []
            }
      }
    })
    const result = await quiesceWslMove(wslMoveCutoverFixture('move-1'), SCOPE, deps)
    expect(result).toMatchObject({ outcome: 'refused', reason: 'terminals-blocked' })
    expect(written.map((cutover) => cutover.phase)).toEqual(['source-fenced'])
    expect(removed).toEqual(['move-1'])
  })

  it('refuses without a journal write when the fence itself cannot be written', async () => {
    const { deps, removed } = fakeDeps({
      writeCutover: () => {
        throw new Error('disk full')
      }
    })
    const result = await quiesceWslMove(wslMoveCutoverFixture('move-1'), SCOPE, deps)
    expect(result).toMatchObject({
      outcome: 'refused',
      reason: 'fence-failed',
      detail: 'disk full',
      fenceLifted: true
    })
    expect(removed).toEqual([])
  })

  it('refuses a live terminal the sleep could not end, and one revived during the capture', async () => {
    const { deps } = fakeDeps({ livePtyIds: () => ['pty-live'] })
    const live = await quiesceWslMove(wslMoveCutoverFixture('move-1'), SCOPE, deps)
    expect(live).toMatchObject({
      outcome: 'refused',
      reason: 'terminals-live',
      liveSessionIds: ['pty-live'],
      fenceLifted: true
    })
    const revived = fakeDeps({
      proveExited: async () => ({ verdict: 'live', sessionIds: ['pty-new'] })
    })
    const result = await quiesceWslMove(wslMoveCutoverFixture('move-1'), SCOPE, revived.deps)
    expect(result).toMatchObject({
      outcome: 'refused',
      reason: 'terminals-live',
      liveSessionIds: ['pty-new']
    })
  })

  it('refuses when the exit proof cannot be verified', async () => {
    const { deps } = fakeDeps({
      proveExited: async () => ({ verdict: 'unverifiable', reason: 'a daemon did not answer' })
    })
    const result = await quiesceWslMove(wslMoveCutoverFixture('move-1'), SCOPE, deps)
    expect(result).toMatchObject({
      outcome: 'refused',
      reason: 'exit-unverifiable',
      detail: 'a daemon did not answer'
    })
  })

  it('refuses a workspace that stays awake after every Sleep attempt', async () => {
    const { deps } = fakeDeps({
      sleepWorkspaces: async (ids) => ({ failedWorktreeIds: [...ids] })
    })
    const result = await quiesceWslMove(wslMoveCutoverFixture('move-1'), SCOPE, deps)
    expect(result).toMatchObject({
      outcome: 'refused',
      reason: 'sleep-failed',
      failedWorktreeIds: SCOPE.workspaceIds
    })
  })

  it('marks the fence held when the journal cannot be removed on refusal', async () => {
    const { deps } = fakeDeps({
      livePtyIds: () => ['pty-live'],
      removeCutover: () => {
        throw new Error('read-only journal')
      }
    })
    const result = await quiesceWslMove(wslMoveCutoverFixture('move-1'), SCOPE, deps)
    expect(result).toMatchObject({ outcome: 'refused', fenceLifted: false })
  })

  it('refuses when the quiesced record cannot be journaled', async () => {
    const { deps } = fakeDeps({
      writeCutover: (cutover) => {
        if (cutover.phase === 'quiesced') {
          throw new Error('quota')
        }
      }
    })
    const result = await quiesceWslMove(wslMoveCutoverFixture('move-1'), SCOPE, deps)
    expect(result).toMatchObject({ outcome: 'refused', reason: 'journal-failed', detail: 'quota' })
  })

  it('serializes concurrent quiesces of one distro and rejects a later phase', async () => {
    const gate = Promise.withResolvers<WslMoveGateInputs>()
    const { deps } = fakeDeps({ gateInputs: () => gate.promise })
    const first = quiesceWslMove(wslMoveCutoverFixture('move-1'), SCOPE, deps)
    const second = await quiesceWslMove(wslMoveCutoverFixture('move-2'), SCOPE, deps)
    expect(second).toMatchObject({ outcome: 'refused', reason: 'quiesce-in-progress' })
    gate.resolve({ panes: [], runningAutomationRunIds: [], activeDispatchIds: [] })
    expect((await first).outcome).toBe('quiesced')
    await expect(
      quiesceWslMove(wslMoveCutoverFixture('move-3', 'quiesced'), SCOPE, deps)
    ).rejects.toThrow('wsl_move_not_prepared')
  })
})

describe('sleepUntilPaused', () => {
  it('retries only the workspaces that stayed awake', async () => {
    const tried: string[][] = []
    const paused: string[][] = []
    const failed = await sleepUntilPaused(
      {
        sleepWorkspaces: async (ids, pausedIds) => {
          paused.push([...pausedIds])
          tried.push([...ids])
          return { failedWorktreeIds: ids.length > 1 ? ['repo-1::b'] : [] }
        },
        wait: async () => {}
      },
      ['repo-1::a', 'repo-1::b']
    )
    expect(failed.failedWorktreeIds).toEqual([])
    expect(paused).toEqual([[], ['repo-1::a']])
    expect(tried).toEqual([['repo-1::a', 'repo-1::b'], ['repo-1::b']])
  })

  it('gives up after the third attempt', async () => {
    let attempts = 0
    const failed = await sleepUntilPaused(
      {
        sleepWorkspaces: async (ids) => {
          attempts += 1
          return { failedWorktreeIds: [...ids] }
        },
        wait: async () => {}
      },
      ['repo-1::a']
    )
    expect(attempts).toBe(3)
    expect(failed.failedWorktreeIds).toEqual(['repo-1::a'])
  })
})
