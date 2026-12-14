import { lstat } from 'node:fs/promises'
import type { WorkspaceCleanupCodexReconciliationReason as Reason } from '../../../../shared/workspace-cleanup/workspace-cleanup-run'
import {
  CODEX_DELETE_SESSION_ID_PATTERN,
  deleteCodexSessionWithCli,
  type SessionDeleteCliResult
} from '../../../ai-vault/deletion/session-delete-command'
import type { CodexStateThreadInfo } from '../../../foreign-sqlite-readers/foreign-sqlite-reader-protocol'
import { readCodexStateThreadInfoFromWorker } from '../../../foreign-sqlite-readers/foreign-sqlite-reader-spawn'
import { readName, type NameState } from './codex-rollout-name-states'
import type { ProtectedRoot } from './codex-rollout-protected-roots'
import {
  classifyCodexReconciliationCliFailure,
  mergeCodexReconciliationSummaries,
  probeCodexDeleteSupport,
  recordCodexReconciliationIssue,
  type CodexDeleteSupportProbe,
  type TrackedChildFile
} from './codex-rollout-reconcile-checks'
import { inspectReconcileDbGroup } from './codex-rollout-reconcile-group-inspection'
import {
  groupDbEntries,
  readHomeStateDbStatus,
  reconcilePathKey,
  type DbGroup
} from './codex-rollout-state-db-groups'

export { mergeCodexReconciliationSummaries, recordCodexReconciliationIssue }

export type CodexSessionCliDeleter = (args: {
  homePath: string
  sessionId: string
}) => Promise<SessionDeleteCliResult>

type SkipReason = Extract<Reason, 'cli-unavailable' | 'cli-unsupported'>
type FailReason = Exclude<Reason, SkipReason>
type SpawnWait = { waitOn: `spawn:${string}` }
type Block = 'changedMidCheck' | 'openInCodex' | 'protected' | 'spawnedChild' | SpawnWait

type ReconcileMeta = {
  attemptedCli: boolean
  trackedChildren?: readonly TrackedChildFile[]
}

export type CodexRolloutReconcileResult =
  | { outcome: 'no-state-db' }
  | ({ outcome: 'reconciled' } & ReconcileMeta)
  | ({ outcome: 'skipped'; reason: SkipReason } & ReconcileMeta)
  | ({ outcome: 'failed'; reason: FailReason; error: string } & ReconcileMeta)
  | ({ outcome: 'blocked'; block: Block } & ReconcileMeta)

export type ReconcileBeforeUnlinkArgs = {
  found: readonly NameState[]
  rolloutId: string
  threadId: string | null
  protectedRoots: readonly ProtectedRoot[]
  isPendingTargetThread?: (threadId: string) => boolean
  shouldDeletePath?: (filePath: string) => Promise<boolean>
  prepareChildren?: (threadIds: readonly string[]) => Promise<void>
  isChildOpen?: (threadId: string) => Promise<boolean>
  isChildReferenced?: (child: { id: string; rolloutPath: string | null }) => Promise<boolean>
  isOpen: () => Promise<boolean>
  signal?: AbortSignal
}

export type CodexRolloutStateReconciler = {
  reconcileBeforeUnlink(args: ReconcileBeforeUnlinkArgs): Promise<CodexRolloutReconcileResult>
}

/** Sweep-scoped: verifies Codex state ownership and spawned descendants, then reconciles via `codex delete`. */
export function createCodexRolloutStateReconciler(
  deps: {
    deleteSession?: CodexSessionCliDeleter
    probeDeleteSupport?: (signal?: AbortSignal) => Promise<CodexDeleteSupportProbe>
    readStateThreadInfo?: (dbPath: string, threadId: string) => Promise<CodexStateThreadInfo>
  } = {}
): CodexRolloutStateReconciler {
  const deleteSession = deps.deleteSession ?? deleteCodexSessionWithCli
  const probeDeleteSupport =
    deps.probeDeleteSupport ?? (deps.deleteSession ? null : probeCodexDeleteSupport)
  const readStateThreadInfo = deps.readStateThreadInfo ?? readCodexStateThreadInfoFromWorker
  let probe: Promise<CodexDeleteSupportProbe> | null = null
  let probeSettled = false
  let cliSkip: SkipReason | null = null
  let cliTrip: 'cli-timeout' | 'cli-failed' | null = null
  let timeouts = 0
  let failures = 0

  return {
    async reconcileBeforeUnlink(args): Promise<CodexRolloutReconcileResult> {
      let attemptedCli = false
      const trackedByPath = new Map<string, TrackedChildFile>()
      const childPathsByGroup = new Map<DbGroup, Map<string, string>>()
      const tracked = (): readonly TrackedChildFile[] | undefined =>
        trackedByPath.size > 0 ? [...trackedByPath.values()] : undefined
      const meta = (): ReconcileMeta => ({ attemptedCli, trackedChildren: tracked() })
      const failed = (reason: FailReason, error: string): CodexRolloutReconcileResult => ({
        outcome: 'failed',
        reason,
        error,
        ...meta()
      })
      const blocked = (block: Block): CodexRolloutReconcileResult => ({
        outcome: 'blocked',
        block,
        ...meta()
      })
      const skipped = (reason: SkipReason): CodexRolloutReconcileResult => ({
        outcome: 'skipped',
        reason,
        ...meta()
      })

      const grouped = await groupDbEntries(args.found, readHomeStateDbStatus)
      if (!grouped.ok) {
        return failed('state-db-unreadable', grouped.error)
      }
      if (grouped.groups.length === 0) {
        return { outcome: 'no-state-db' }
      }
      if (!args.threadId || !CODEX_DELETE_SESSION_ID_PATTERN.test(args.threadId)) {
        return failed('invalid-thread-id', 'Invalid Codex thread ID.')
      }
      const sessionId = args.threadId
      const isReverted = args.rolloutId !== sessionId

      const inspections = await Promise.all(
        grouped.groups.map((group) =>
          inspectReconcileDbGroup({
            ...args,
            group,
            sessionId,
            isReverted,
            readInfo: readStateThreadInfo
          })
        )
      )
      for (const [index, inspection] of inspections.entries()) {
        if (inspection.kind === 'unreadable') {
          return failed('state-db-unreadable', inspection.error)
        }
        if (inspection.kind === 'blocked') {
          return blocked(inspection.block)
        }
        childPathsByGroup.set(grouped.groups[index], new Map(inspection.children))
        for (const file of inspection.tracked) {
          trackedByPath.set(reconcilePathKey(file.path), file)
        }
      }
      if (isReverted) {
        return { outcome: 'no-state-db' }
      }

      const verify = async (
        group: DbGroup,
        homePath: string
      ): Promise<Block | 'unreadable' | null> => {
        if (await args.isOpen()) {
          return 'openInCodex'
        }
        const status = await readHomeStateDbStatus(homePath)
        if (
          status.kind !== 'present' ||
          status.sqliteKey !== group.sqliteKey ||
          status.dbDir !== group.dbDir ||
          status.stateDbPath !== group.stateDbPath
        ) {
          return 'changedMidCheck'
        }
        const info = await readStateThreadInfo(group.stateDbPath, sessionId)
        if (!info.ok) {
          return 'unreadable'
        }
        const expectedChildren = childPathsByGroup.get(group)
        if (
          info.children.some(
            (child) => !child.rolloutPath || expectedChildren?.get(child.id) !== child.rolloutPath
          )
        ) {
          return 'spawnedChild'
        }
        for (const [path, file] of trackedByPath) {
          const entry = await lstat(path, { bigint: true }).catch(() => null)
          const content = entry
            ? entry.ino === 0n
              ? `path:${path}`
              : `${entry.dev}:${entry.ino}`
            : null
          if (
            entry &&
            (content !== file.content ||
              entry.size !== BigInt(file.size) ||
              entry.nlink !== file.nlink)
          ) {
            return 'spawnedChild'
          }
        }
        for (const child of info.children) {
          if (args.isChildOpen && (await args.isChildOpen(child.id))) {
            return 'spawnedChild'
          }
        }
        return null
      }

      const step = async (
        groupIndex: number,
        homeIndex: number
      ): Promise<CodexRolloutReconcileResult> => {
        if (groupIndex >= grouped.groups.length) {
          return { outcome: 'reconciled', ...meta() }
        }
        const group = grouped.groups[groupIndex]
        const homePath = group.homes[homeIndex]?.homePath
        if (!homePath) {
          return failed('state-db-unreadable', 'Missing Codex state database home.')
        }
        const verification = await verify(group, homePath)
        if (verification === 'unreadable') {
          return failed(
            'state-db-unreadable',
            'Codex state database changed during reconciliation.'
          )
        }
        if (verification) {
          return blocked(verification)
        }
        args.signal?.throwIfAborted()
        if (cliSkip) {
          return skipped(cliSkip)
        }
        if (cliTrip) {
          return failed(cliTrip, 'Skipped after repeated Codex CLI failures.')
        }
        if (probeDeleteSupport) {
          const firstProbe = !probeSettled
          probe ??= probeDeleteSupport(args.signal)
          const support = await probe
          probeSettled = true
          if (support === 'cli-unavailable' || support === 'cli-unsupported') {
            return skipped((cliSkip = support))
          }
          if (firstProbe) {
            const afterProbe = await verify(group, homePath)
            if (afterProbe === 'unreadable') {
              return failed(
                'state-db-unreadable',
                'Codex state database changed during reconciliation.'
              )
            }
            if (afterProbe) {
              return blocked(afterProbe)
            }
          }
        }

        attemptedCli = true
        const result = await deleteSession({ homePath, sessionId })
        args.signal?.throwIfAborted()
        if (result.outcome === 'deleted' || result.outcome === 'not-found') {
          timeouts = 0
          failures = 0
          return step(groupIndex + 1, 0)
        }
        const reason = classifyCodexReconciliationCliFailure(result.error)
        if (reason === 'cli-unavailable' || reason === 'cli-unsupported') {
          return skipped((cliSkip = reason))
        }
        const remaining = await Promise.all(args.found.map((state) => readName(state.name)))
        if (remaining.every((state) => state === null)) {
          return { outcome: 'reconciled', ...meta() }
        }
        if (reason !== 'cli-timeout' && homeIndex + 1 < group.homes.length) {
          return step(groupIndex, homeIndex + 1)
        }
        if (reason === 'cli-timeout' ? ++timeouts >= 2 : ++failures >= 3) {
          cliTrip = reason === 'cli-timeout' ? 'cli-timeout' : 'cli-failed'
        }
        return failed(reason, result.error)
      }
      return step(0, 0)
    }
  }
}
