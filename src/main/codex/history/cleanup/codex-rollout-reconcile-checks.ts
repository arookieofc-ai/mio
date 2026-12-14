import { runProcess } from '@mio/process-host'
import type {
  WorkspaceCleanupCodexReconciliationReason as Reason,
  WorkspaceCleanupCodexReconciliationSummary as Summary
} from '../../../../shared/workspace-cleanup/workspace-cleanup-run'
import { resolveCodexCommandForDelete } from '../../../codex-cli/command'
import {
  isWindowsOnlyAgentCommand,
  WINDOWS_ONLY_AGENT_CLI_DIR
} from '../../../codex-cli/windows-only-agent-cli'
import { codexPhysicalRolloutId } from '../../../native-chat/transcript-history/codex/codex-rollout-history-source'
import { codexRolloutThreadId } from './codex-rollout-names'
import type { RolloutTarget } from './codex-rollout-workspace-references'
import { reconcileErrorMessage } from './codex-rollout-state-db-groups'

const CLI_UNSUPPORTED =
  /unrecognized subcommand|unknown (?:sub)?command|invalid subcommand|no such command|unexpected argument ['"]?(?:--no-daemon|delete|--force)['"]?|Usage:\s+codex\s+\[OPTIONS\]\s+\[PROMPT\]/i
const CLI_UNAVAILABLE =
  /\bENOENT\b|not recognized as an internal or external command|command not found|spawn\b.*\bno such file or directory/i

export type RolloutDeleteTotals = {
  deleted: number
  failed: number
  freedBytes: number
  codexReconciliation?: Summary
}

export type CodexDeleteSupportProbe =
  | 'supported'
  | 'cli-unsupported'
  | 'cli-unavailable'
  | 'probe-failed'

export type TrackedChildFile = {
  path: string
  size: number
  content: string
  nlink: bigint
}

export type GroupInspectOutcome =
  | { kind: 'ok'; tracked: TrackedChildFile[]; children: [string, string][] }
  | { kind: 'blocked'; block: 'protected' | 'spawnedChild' | { waitOn: `spawn:${string}` } }
  | { kind: 'unreadable'; error: string }

export const classifyCodexReconciliationCliFailure = (error: string): Reason =>
  /timed out/i.test(error)
    ? 'cli-timeout'
    : CLI_UNSUPPORTED.test(error)
      ? 'cli-unsupported'
      : CLI_UNAVAILABLE.test(error) || error.includes(WINDOWS_ONLY_AGENT_CLI_DIR)
        ? 'cli-unavailable'
        : 'cli-failed'

export function mergeCodexReconciliationSummaries(
  first?: Summary,
  second?: Summary
): Summary | undefined {
  if (!second) {
    return first
  }
  const reasons: Partial<Record<Reason, number>> = { ...first?.reasons }
  for (const reason of [
    'cli-unavailable',
    'cli-unsupported',
    'cli-failed',
    'cli-timeout',
    'state-db-unreadable',
    'invalid-thread-id'
  ] as const) {
    const count = second.reasons[reason]
    if (count) {
      reasons[reason] = (reasons[reason] ?? 0) + count
    }
  }
  return {
    skipped: (first?.skipped ?? 0) + second.skipped,
    failed: (first?.failed ?? 0) + second.failed,
    reasons
  }
}

export const recordCodexReconciliationIssue = (
  current: Summary | undefined,
  kind: 'skipped' | 'failed',
  reason: Reason
): Summary =>
  mergeCodexReconciliationSummaries(current, {
    skipped: Number(kind === 'skipped'),
    failed: Number(kind === 'failed'),
    reasons: { [reason]: 1 }
  })!

export async function probeCodexDeleteSupport(
  signal?: AbortSignal
): Promise<CodexDeleteSupportProbe> {
  signal?.throwIfAborted()
  const program = await resolveCodexCommandForDelete()
  signal?.throwIfAborted()
  if (isWindowsOnlyAgentCommand(program)) {
    return 'cli-unavailable'
  }
  const result = await runProcess(
    {
      program,
      args: ['--no-daemon', 'delete', '--help'],
      env: process.env,
      timeoutMs: 10_000,
      maxOutputBytes: 65_536,
      signal
    },
    'tail'
  ).catch((error: unknown) => {
    signal?.throwIfAborted()
    return {
      code: null,
      stdout: '',
      stderr: reconcileErrorMessage(error),
      timedOut: false
    }
  })
  signal?.throwIfAborted()
  const output = `${result.stdout}\n${result.stderr}`.trim()
  if (result.timedOut) {
    return 'probe-failed'
  }
  if (result.code === 0 && /Usage:\s+codex\s+delete\b/i.test(output) && /--force\b/.test(output)) {
    return 'supported'
  }
  if ((result.code === 0 && /Usage:\s+codex\b/i.test(output)) || CLI_UNSUPPORTED.test(output)) {
    return 'cli-unsupported'
  }
  return CLI_UNAVAILABLE.test(output) ? 'cli-unavailable' : 'probe-failed'
}

export function createPendingThreadTracker(targets: readonly RolloutTarget[]) {
  const counts = new Map<string, number>()
  const bump = (path: string, delta: number) => {
    const threadId = codexRolloutThreadId(path)
    if (threadId && codexPhysicalRolloutId(path) === threadId) {
      counts.set(threadId, Math.max(0, (counts.get(threadId) ?? 0) + delta))
    }
  }
  targets.forEach((target) => bump(target.filePath, 1))
  return {
    isPending: (id: string) => (counts.get(id) ?? 0) > 0,
    markDone: (path: string) => bump(path, -1)
  }
}
