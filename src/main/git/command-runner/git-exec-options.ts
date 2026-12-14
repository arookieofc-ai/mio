// Bound output to avoid V8 string overflow; match the relay's MAX_GIT_BUFFER.
export const DEFAULT_GIT_MAX_BUFFER = 10 * 1024 * 1024

import type { GitAdmissionTier } from '../../../shared/rpc-contract/source-control/git-admission-tier-params'

type GitCommandExecutionContext = {
  cwd: string
  /** Byte backstop; defaults to DEFAULT_GIT_MAX_BUFFER. */
  maxBuffer?: number
  /** Overrides only the default read deadline in tests; an explicit timeout still wins. */
  timeoutMsForTest?: number
  env?: NodeJS.ProcessEnv
  wslDistro?: string
  preferWslDirectGit?: boolean
  /** Scheduler priority for this child; status is the safe default. */
  admissionTier?: GitAdmissionTier
  signal?: AbortSignal
}

export type GitExecOptions = GitCommandExecutionContext & {
  encoding?: BufferEncoding | 'buffer'
  timeout?: number
  stdin?: string
  /** Cancels admission only; a running child still finishes. */
  admissionSignal?: AbortSignal
  /** Rechecks owner eligibility after admission, before starting the child. */
  canStart?: () => boolean
  /** Like canStart, awaited once admitted; it must not run Git itself, which could wait on this slot. */
  beforeStart?: () => Promise<boolean>
  /** Runs the host's Git even in a WSL-runtime project (local-git-runtime-route.ts); say why. */
  hostGit?: true
  useConfiguredSshCommandForNetwork?: boolean
  terminationBarrier?: boolean | 'wait-for-posix-group'
  observeChildTermination?: (terminated: Promise<void>, writes: boolean) => void
  /** Observes the Git runtime selected for each capture attempt, including retries. */
  observeGitRuntime?: (runsIn: string) => void
  /** File materialization during worktree creation has a separate concurrency budget. */
  admissionClass?: 'checkout'
  /** Skips general admission; only for a caller that bounds its own concurrency (worktree deletes). */
  admissionExempt?: true
  /** Native macOS deletion spawns use the shared process worker. */
  spawnOnWorkerThread?: boolean
  /** Observe stderr without changing capture/errors; incompatible with terminationBarrier. */
  onStderr?: (chunk: string) => void
}

export type GitBufferExecOptions = GitCommandExecutionContext & {
  timeout?: number
  stdin?: string
}

/** Result of a streamed git command; `stoppedEarly` is true when onStdout asked to stop before the child exited. */
export type GitStreamResult = { stoppedEarly: boolean }

export type GitStreamOptions = GitCommandExecutionContext & {
  /** Runs the host's Git even in a WSL-runtime project (local-git-runtime-route.ts); say why. */
  hostGit?: true
  /** Independent stderr cap for parsers that stream an arbitrarily large population. */
  maxStderrBuffer?: number
  /** Explicit wall-clock deadline; read commands default to the production backstop. */
  timeoutMs?: number
  /** Return true to kill the child and resolve with stoppedEarly=true. */
  onStdout: (chunk: string) => boolean | void
}
