import { compareFileNames } from '../../../../../src/shared/file-listing/file-name-sort'
import type { Translate } from '../../../i18n/mobile-i18n'
import type {
  DiffComment,
  DiffReviewScope,
  MobileDiffReviewState
} from '../../../../../src/shared/file-review/diff-comment-types'
import type {
  MobileGitBranchChangeEntry,
  MobileGitChangedFile
} from '../../branches/git-compare-reply-schema'
import {
  isMobileGitDiscardableEntry,
  isMobileGitStageableEntry,
  isMobileGitUnstageableEntry
} from '../../changes/mobile-git-status'
import type * as GitStatus from '../../../../../src/shared/git/status/git-status-types'
import type { MobileGitStatusEntry } from '../../git/git-status-reply-schema'
import {
  buildMobileDiffIdentity,
  didMobileDiffReviewFileChangeSinceReview,
  isMobileDiffReviewFileReviewed
} from './mobile-diff-review-state'

// The screen walks one section: uncommitted, staged, committed on the branch, or one commit's files.
export type MobileDiffReviewSection = DiffReviewScope | 'commit'
export type MobileDiffReviewQueueFilter = 'all' | MobileDiffReviewSection

export function mobileDiffReviewItemSubtitle(scope: MobileDiffReviewSection, t: Translate): string {
  switch (scope) {
    case 'staged':
      return t('session.diffReviewQueue.staged', 'Staged')
    case 'branch':
      return t('session.diffReviewQueue.committedOnBranch', 'Committed on branch')
    case 'commit':
      return t('session.diffReviewQueue.inCommit', 'In this commit')
    case 'unstaged':
      return t('session.diffReviewQueue.unstaged', 'Unstaged')
  }
}

export type MobileDiffReviewQueueItem = {
  key: string
  scope: MobileDiffReviewSection
  area: GitStatus.GitStagingArea | 'branch' | 'commit'
  filePath: string
  oldPath?: string
  status: GitStatus.GitFileStatus
  title: string
  added?: number
  removed?: number
  canStage: boolean
  canUnstage: boolean
  canDiscard: boolean
  isGeneratedOrLockFile: boolean
  diffIdentity: string
  noteCount: number
  unsentNoteCount: number
  staleNoteCount: number
  reviewedAt?: number
  isReviewed: boolean
  changedSinceReview: boolean
}

export type BuildMobileDiffReviewQueueInput = {
  worktreeId: string
  statusEntries: readonly MobileGitStatusEntry[]
  branchEntries: readonly MobileGitBranchChangeEntry[]
  branchHeadOid?: string | null
  branchMergeBase?: string | null
  /** A commit's files, read-only: no notes, no viewed state. */
  commitEntries?: readonly MobileGitChangedFile[]
  comments: readonly DiffComment[]
  reviewState: MobileDiffReviewState
}

const SCOPE_SORT_ORDER: Record<MobileDiffReviewSection, number> = {
  unstaged: 0,
  staged: 1,
  branch: 2,
  commit: 3
}

function scopeForStatusArea(area: GitStatus.GitStagingArea): DiffReviewScope {
  return area === 'staged' ? 'staged' : 'unstaged'
}

export function createMobileDiffReviewFileKey(
  scope: MobileDiffReviewSection,
  area: MobileDiffReviewQueueItem['area'],
  filePath: string,
  oldPath?: string
): string {
  return [scope, area, oldPath ?? '', filePath].join('\0')
}

function statusEntryIdentity(entry: MobileGitStatusEntry, scope: DiffReviewScope): string {
  return buildMobileDiffIdentity([
    scope,
    entry.area ?? '',
    entry.status,
    entry.oldPath ?? '',
    entry.path,
    String(entry.added ?? ''),
    String(entry.removed ?? ''),
    entry.conflictStatus ?? '',
    // Why: restaging or index rewrites can keep line counts; omit when absent so older hosts keep the count-only identity.
    ...(entry.indexOid ? [entry.indexOid] : [])
  ])
}

function branchEntryIdentity(
  entry: MobileGitBranchChangeEntry,
  branchHeadOid: string | null | undefined,
  branchMergeBase: string | null | undefined
): string {
  return buildMobileDiffIdentity([
    'branch',
    branchMergeBase ?? '',
    branchHeadOid ?? '',
    entry.status,
    entry.oldPath ?? '',
    entry.path,
    String(entry.added ?? ''),
    String(entry.removed ?? '')
  ])
}

function isGeneratedOrLockFile(filePath: string): boolean {
  const normalized = filePath.toLowerCase()
  return (
    normalized.endsWith('package-lock.json') ||
    normalized.endsWith('pnpm-lock.yaml') ||
    normalized.endsWith('yarn.lock') ||
    normalized.endsWith('bun.lockb') ||
    normalized.endsWith('.lock') ||
    normalized.includes('/dist/') ||
    normalized.includes('/build/') ||
    normalized.includes('/coverage/') ||
    normalized.endsWith('.generated.ts') ||
    normalized.endsWith('.generated.tsx')
  )
}

export function mobileDiffReviewCommentMatchesItem(
  comment: DiffComment,
  item: Pick<MobileDiffReviewQueueItem, 'filePath' | 'oldPath' | 'scope' | 'diffIdentity'>
): boolean {
  // Notes belong to the worktree's changes; a past commit's files carry none.
  if (
    item.scope === 'commit' ||
    comment.source === 'markdown' ||
    comment.filePath !== item.filePath
  ) {
    return false
  }
  if (comment.scope !== undefined && comment.scope !== item.scope) {
    return false
  }
  if (comment.oldPath !== undefined && comment.oldPath !== item.oldPath) {
    return false
  }
  return true
}

function queueNoteCounts(
  item: Pick<MobileDiffReviewQueueItem, 'filePath' | 'oldPath' | 'scope' | 'diffIdentity'>,
  comments: readonly DiffComment[]
): { noteCount: number; unsentNoteCount: number; staleNoteCount: number } {
  let noteCount = 0
  let unsentNoteCount = 0
  let staleNoteCount = 0
  for (const comment of comments) {
    if (!mobileDiffReviewCommentMatchesItem(comment, item)) {
      continue
    }
    noteCount += 1
    if (comment.sentAt === undefined) {
      unsentNoteCount += 1
    }
    if (comment.diffIdentity !== undefined && comment.diffIdentity !== item.diffIdentity) {
      staleNoteCount += 1
    }
  }
  return { noteCount, unsentNoteCount, staleNoteCount }
}

type PlaceableStatusEntry = MobileGitStatusEntry & { area: GitStatus.GitStagingArea }

function isPlaceableStatusEntry(entry: MobileGitStatusEntry): entry is PlaceableStatusEntry {
  return entry.area !== undefined
}

function queueFile(
  entry: Pick<MobileGitChangedFile, 'path' | 'oldPath' | 'added' | 'removed'>,
  scope: MobileDiffReviewSection,
  area: MobileDiffReviewQueueItem['area'],
  status: GitStatus.GitFileStatus,
  diffIdentity: string
) {
  return {
    key: createMobileDiffReviewFileKey(scope, area, entry.path, entry.oldPath),
    scope,
    area,
    filePath: entry.path,
    oldPath: entry.oldPath,
    status,
    title: entry.path,
    added: entry.added,
    removed: entry.removed,
    canStage: false,
    canUnstage: false,
    canDiscard: false,
    isGeneratedOrLockFile: isGeneratedOrLockFile(entry.path),
    diffIdentity
  }
}

function withFileReviewState(
  item: ReturnType<typeof queueFile>,
  comments: readonly DiffComment[],
  reviewState: MobileDiffReviewState
): MobileDiffReviewQueueItem {
  const reviewFileState = reviewState.files[item.key]
  return {
    ...item,
    ...queueNoteCounts(item, comments),
    reviewedAt: reviewFileState?.reviewedAt,
    isReviewed: isMobileDiffReviewFileReviewed(reviewFileState, item.diffIdentity),
    changedSinceReview: didMobileDiffReviewFileChangeSinceReview(reviewFileState, item.diffIdentity)
  }
}

function statusEntryToQueueItem(
  entry: PlaceableStatusEntry,
  comments: readonly DiffComment[],
  reviewState: MobileDiffReviewState
): MobileDiffReviewQueueItem {
  const scope = scopeForStatusArea(entry.area)
  const item = queueFile(entry, scope, entry.area, entry.status, statusEntryIdentity(entry, scope))
  item.canStage = isMobileGitStageableEntry(entry)
  item.canUnstage = isMobileGitUnstageableEntry(entry)
  item.canDiscard = isMobileGitDiscardableEntry(entry)
  return withFileReviewState(item, comments, reviewState)
}

function branchEntryToQueueItem(
  entry: MobileGitBranchChangeEntry,
  input: BuildMobileDiffReviewQueueInput,
  comments: readonly DiffComment[]
): MobileDiffReviewQueueItem {
  const diffIdentity = branchEntryIdentity(entry, input.branchHeadOid, input.branchMergeBase)
  return withFileReviewState(
    queueFile(entry, 'branch', 'branch', entry.status, diffIdentity),
    comments,
    input.reviewState
  )
}

function commitEntryToQueueItem(entry: MobileGitChangedFile): MobileDiffReviewQueueItem {
  return {
    ...queueFile(entry, 'commit', 'commit', entry.status ?? 'modified', ''),
    noteCount: 0,
    unsentNoteCount: 0,
    staleNoteCount: 0,
    isReviewed: false,
    changedSinceReview: false
  }
}

export function buildMobileDiffReviewQueue(
  input: BuildMobileDiffReviewQueueInput
): MobileDiffReviewQueueItem[] {
  const commentsByPath = new Map<string, DiffComment[]>()
  for (const comment of input.comments) {
    const comments = commentsByPath.get(comment.filePath) ?? []
    comments.push(comment)
    commentsByPath.set(comment.filePath, comments)
  }
  const queue = [
    ...input.statusEntries
      .filter(isPlaceableStatusEntry)
      .map((entry) =>
        statusEntryToQueueItem(entry, commentsByPath.get(entry.path) ?? [], input.reviewState)
      ),
    ...input.branchEntries.map((entry) =>
      branchEntryToQueueItem(entry, input, commentsByPath.get(entry.path) ?? [])
    ),
    ...(input.commitEntries ?? []).map(commitEntryToQueueItem)
  ]
  queue.sort(
    (first, second) =>
      SCOPE_SORT_ORDER[first.scope] - SCOPE_SORT_ORDER[second.scope] ||
      Number(first.isGeneratedOrLockFile) - Number(second.isGeneratedOrLockFile) ||
      compareFileNames(first.filePath, second.filePath)
  )
  return queue
}

export function filterMobileDiffReviewQueue(
  queue: readonly MobileDiffReviewQueueItem[],
  filter: MobileDiffReviewQueueFilter
): MobileDiffReviewQueueItem[] {
  return filter === 'all' ? [...queue] : queue.filter((item) => item.scope === filter)
}
