import { describe, expect, it, vi } from 'vitest'
import type { QaRun } from '../../../shared/automations/qa-workflow'
import type { ResolvedRuntimeFileTarget } from '../../runtime/files/file-target'

const runWorkflowCommand = vi.hoisted(() => vi.fn())
const runtimeFileSshTargetId = vi.hoisted(() => vi.fn(() => undefined))

vi.mock('../dispatch/workflow-command-shell', () => ({ runWorkflowCommand }))
vi.mock('../../runtime/files/file-target', () => ({ runtimeFileSshTargetId }))

import { createRuntimeQaEffects } from './runtime-qa-effects'

const run = (): QaRun => ({
  id: 'run-1',
  automationId: 'automation-1',
  workspaceId: 'workspace-1',
  title: 'QA revision check',
  rule: {
    cwd: 'D:\\repo',
    command: 'pnpm test',
    project: { provider: 'github', host: 'github.com', owner: 'owner', repo: 'repo' },
    ai: false
  },
  pipeline: { taskId: 'run-1', stages: {}, completed: false },
  revision: 1,
  feedback: [],
  test: { passed: true, output: 'ok', sha: 'abc1234' }
})

describe('RuntimeQaEffects', () => {
  it('rejects submission when the workspace changed after self-test', async () => {
    runWorkflowCommand.mockResolvedValue({ stdout: 'def5678\n' })
    const runtime = {
      resolveRuntimeFileTarget: vi.fn(
        async () =>
          // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the mock only needs the resolved worktree path and local execution host consumed by this test.
          ({
            worktree: { path: 'D:\\repo' },
            executionHostId: 'local'
          }) as unknown as ResolvedRuntimeFileTarget
      )
    }
    const effects = createRuntimeQaEffects({ runtime })

    await expect(effects.verify(run())).rejects.toThrow(
      'Workspace changed after self-test. Run the self-test again.'
    )
  })

  it('allows submission when the workspace still matches self-test', async () => {
    runWorkflowCommand.mockResolvedValue({ stdout: 'abc1234\n' })
    const runtime = {
      resolveRuntimeFileTarget: vi.fn(
        async () =>
          // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the mock only needs the resolved worktree path and local execution host consumed by this test.
          ({
            worktree: { path: 'D:\\repo' },
            executionHostId: 'local'
          }) as unknown as ResolvedRuntimeFileTarget
      )
    }
    const effects = createRuntimeQaEffects({ runtime })

    await expect(effects.verify(run())).resolves.toBeUndefined()
  })
})
