import type { StateCreator } from 'zustand'
import type { AppState } from '../../../types'
import { createGenerationActions, generationWorktreeKey } from './generation-records'
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'

export type CommitMessageGenerationContext = {
  worktreeId: string
  worktreePath: string
  connectionId?: string
  requestId: number
  /** The worktree owner's transport, captured when the request started. */
  runtimeTarget: RuntimeClientTarget
}

export type CommitMessageGenerationStatus = 'idle' | 'running' | 'canceled' | 'failed' | 'succeeded'

export type CommitMessageGenerationRecord = {
  context: CommitMessageGenerationContext
  status: CommitMessageGenerationStatus
  message: string | null
  error: string | null
  hydrated: boolean
}

export type CommitMessageGenerationRecords = Record<string, CommitMessageGenerationRecord>

export type CommitMessageGenerationSlice = {
  commitMessageGenerationRequestSeq: number
  commitMessageGenerationRecords: CommitMessageGenerationRecords
  allocateCommitMessageGenerationRequestId: () => number
  setCommitMessageGenerationRecord: (key: string, record: CommitMessageGenerationRecord) => void
  updateCommitMessageGenerationRecord: (
    key: string,
    updater: (record: CommitMessageGenerationRecord | null) => CommitMessageGenerationRecord | null
  ) => void
  pruneCommitMessageGenerationRecords: (liveWorktreeKeys: ReadonlySet<string>) => void
}

export function getCommitMessageGenerationRecordKey(
  worktreeId: string | null | undefined,
  worktreePath: string | null | undefined
): string | null {
  return generationWorktreeKey(worktreeId, worktreePath)
}

export function createRunningCommitMessageGenerationRecord(
  context: CommitMessageGenerationContext
): CommitMessageGenerationRecord {
  return {
    context,
    status: 'running',
    message: null,
    error: null,
    hydrated: false
  }
}

export function resolveCommitMessageGenerationSuccess({
  record,
  requestId,
  message
}: {
  record: CommitMessageGenerationRecord | null | undefined
  requestId: number
  message: string
}): CommitMessageGenerationRecord | null {
  if (!record || record.context.requestId !== requestId || record.status !== 'running') {
    return null
  }
  return {
    ...record,
    status: 'succeeded',
    message,
    error: null,
    hydrated: false
  }
}

export function resolveCommitMessageGenerationFailure({
  record,
  requestId,
  error,
  canceled = false
}: {
  record: CommitMessageGenerationRecord | null | undefined
  requestId: number
  error: string | null
  canceled?: boolean
}): CommitMessageGenerationRecord | null {
  if (!record || record.context.requestId !== requestId || record.status !== 'running') {
    return null
  }
  return {
    ...record,
    status: canceled ? 'canceled' : 'failed',
    message: null,
    error: canceled ? null : error,
    hydrated: false
  }
}

export function resolveCommitMessageGenerationCancel(
  record: CommitMessageGenerationRecord | null | undefined
): CommitMessageGenerationRecord | null {
  if (!record || record.status !== 'running') {
    return null
  }
  return {
    ...record,
    status: 'canceled',
    error: null,
    hydrated: false
  }
}

export function markCommitMessageGenerationHydrated(
  record: CommitMessageGenerationRecord | null | undefined
): CommitMessageGenerationRecord | null {
  if (!record || record.status !== 'succeeded') {
    return null
  }
  return {
    ...record,
    hydrated: true
  }
}

export const createCommitMessageGenerationSlice: StateCreator<
  AppState,
  [],
  [],
  CommitMessageGenerationSlice
> = (set) => {
  const actions = createGenerationActions(
    set,
    'commitMessageGenerationRequestSeq',
    (state) => state.commitMessageGenerationRecords,
    (records) => ({ commitMessageGenerationRecords: records })
  )
  return {
    commitMessageGenerationRequestSeq: 0,
    commitMessageGenerationRecords: {},
    allocateCommitMessageGenerationRequestId: actions.allocateRequestId,
    setCommitMessageGenerationRecord: actions.setRecord,
    updateCommitMessageGenerationRecord: actions.updateRecord,
    pruneCommitMessageGenerationRecords: actions.pruneRecords
  }
}
