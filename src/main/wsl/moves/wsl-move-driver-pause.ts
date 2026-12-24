import { randomUUID } from 'node:crypto'
import { PROJECT_MOVE_PAUSE_PROTOCOL } from '../../../shared/project/move/project-move-pause'
import type { WslMoveSleepResult } from '../../persistence/moving-wsl-projects/quiescence/wsl-move-quiesce'
import type { MioRuntimeService } from '../../runtime/mio-runtime'
import type { WslMoveDesktopEvents } from './wsl-move-desktop-events'
import { wslMoveSleepFailures, type WslMoveSleepFacts } from './wsl-move-driver-sleep-failures'

export async function pauseWorkspacesForProjectMove(
  runtime: MioRuntimeService,
  events: WslMoveDesktopEvents,
  workspaceIds: readonly string[],
  pausedIds: readonly string[],
  facts: Omit<WslMoveSleepFacts, 'pausedIds'>
): Promise<WslMoveSleepResult> {
  const remaining = new Set(workspaceIds)
  if (workspaceIds.length === 0) {
    return { failedWorktreeIds: [] }
  }
  if (remaining.size !== workspaceIds.length) {
    throw new Error('project_move_pause_invalid_scope')
  }
  const window = events.pauseWindow()
  const envelope = { requestId: randomUUID(), protocol: PROJECT_MOVE_PAUSE_PROTOCOL } as const
  try {
    const prepared = await window.request({
      ...envelope,
      phase: 'prepare',
      worktreeIds: [...workspaceIds]
    })
    if (
      prepared.phase !== 'prepare' ||
      prepared.targets.some((target) => !remaining.delete(target.worktreeId)) ||
      remaining.size > 0
    ) {
      throw new Error('project_move_pause_bad_response')
    }
    const outcomes = await runtime.sleepWorkspaces({
      targets: prepared.targets,
      projectMovePauseId: envelope.requestId,
      onSleepNotice: window.notify,
      markChatsAsleep: false
    })
    const slept = await wslMoveSleepFailures(outcomes, { ...facts, pausedIds })
    const successfulWorktreeIds = outcomes
      .filter((outcome) => !outcome.failure && !outcome.chatFailed && !outcome.vmSuspendFailure)
      .map((outcome) => outcome.worktreeId)
    // The manifest reads the session the window persisted after its sleep followers finished.
    await window.request({ ...envelope, phase: 'persist', successfulWorktreeIds })
    return slept
  } finally {
    window.release({ ...envelope, phase: 'release' })
  }
}
