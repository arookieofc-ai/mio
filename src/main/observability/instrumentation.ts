import { withSpan, type ActiveSpan } from './tracer'

export {
  withGitSpan,
  startGitSpan,
  _resetGitSpanSamplingForTests,
  _gitSpanSamplingBucketCountForTests,
  type GitSpanArgs
} from './git-execution-spans'

export type WorktreeSpanArgs = {
  readonly stage: 'clone' | 'checkout' | 'install' | 'create' | 'remove'
  readonly path?: string
}

/** Expose the span to capture phase waits beyond git child processes. */
export async function withWorktreeSpan<T>(
  meta: WorktreeSpanArgs,
  fn: (span: ActiveSpan) => Promise<T>
): Promise<T> {
  return withSpan(
    `worktree.${meta.stage}`,
    async (span) => {
      span.setAttribute('worktree.stage', meta.stage)
      if (meta.path) {
        span.setAttribute('worktree.path', meta.path)
      }
      return await fn(span)
    },
    { attributes: { kind: 'worktree' } }
  )
}

type WorktreePhaseInterval = { readonly startedAtMs: number; readonly durationMs: number }

/** Union phase intervals to avoid double-counting concurrent work. */
function measuredWallClockMs(phases: readonly WorktreePhaseInterval[]): number {
  const intervals = [...phases]
    .map((phase) => [phase.startedAtMs, phase.startedAtMs + phase.durationMs] as const)
    .sort((left, right) => left[0] - right[0])
  let covered = 0
  let openedAt: number | null = null
  let closesAt = 0
  for (const [start, end] of intervals) {
    if (openedAt === null) {
      openedAt = start
      closesAt = end
      continue
    }
    if (start <= closesAt) {
      closesAt = Math.max(closesAt, end)
      continue
    }
    covered += closesAt - openedAt
    openedAt = start
    closesAt = end
  }
  return openedAt === null ? 0 : covered + (closesAt - openedAt)
}

export function worktreeCreateUnattributedMs(timing: {
  totalDurationMs: number
  phases: readonly WorktreePhaseInterval[]
}): number {
  return Math.max(0, Math.round(timing.totalDurationMs - measuredWallClockMs(timing.phases)))
}
