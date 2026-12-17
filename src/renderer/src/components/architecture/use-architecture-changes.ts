import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ChangedFile } from '../../../../shared/architecture/change-impact'
import { summarizedToolEditFiles } from '../../../../shared/native-chat/tools/native-chat-edit-cards'
import {
  normalizeRuntimePathForComparison,
  relativePathInsideRoot,
  resolveRuntimePath
} from '../../../../shared/file-access/cross-platform-path'
import { isFloatingWorkspaceId } from '../../../../shared/workspace/identity/floating-workspace-worktree'
import { getRuntimeGitStatus } from '@/runtime/source-control/git/runtime-git-status-client'
import { getRuntimeGitCommitCompare } from '@/runtime/source-control/git/runtime-git-diff-client'
import {
  getLastFocusedChatTabId,
  useWorktreeChatTurnDiffRecords,
  type ChatTurnDiffSessionRecord
} from '@/store/native-chat/chat-turn-diffs-store'
import { aggregateChatTurnDiffFiles } from '@/store/native-chat/chat-turn-diffs-summary'
import { findChatDiffTabTitle } from '@/store/native-chat/chat-turn-diffs-focus'
import { useAppStore } from '@/store'
import { useTranslate } from '@/i18n/use-translate'
import { buildConcurrentFileOverlap } from '../right-sidebar/source-control/chat-changes/concurrent-file-overlap-model'
import { architectureScanRoot, type ArchitectureWorkspace } from './architecture-snapshot'
import {
  resolveEffectiveArchitectureWorkspace,
  type ArchitectureSessionContext
} from './architecture-session-target'

type Selection = { key: string; turn: string | null }
type ChangeSet = {
  files: ChangedFile[]
  truncated: boolean
  unavailable?: boolean
  turnStarts?: { first: number; last: number }
}
type GitChanges = ChangeSet & {
  head?: string
  revision: number
  commit: boolean
  workspaceKey: string
}

function chatId(record: Pick<ChatTurnDiffSessionRecord, 'tabId' | 'sessionId'>) {
  return JSON.stringify([record.tabId, record.sessionId])
}

function matchesWorkspace(record: ChatTurnDiffSessionRecord, workspace: ArchitectureWorkspace) {
  const context = record.fileLinkContext
  const { target, worktreePath, worktreeId } = workspace
  const host = target.kind === 'environment' ? target.environmentId : null
  if (!context || context.worktreeId !== worktreeId || context.runtimeEnvironmentId !== host) {
    return false
  }
  if (isFloatingWorkspaceId(worktreeId)) {
    return true
  }
  return (
    normalizeRuntimePathForComparison(context.worktreePath) ===
    normalizeRuntimePathForComparison(worktreePath)
  )
}

function sessionChanges(
  record: ChatTurnDiffSessionRecord | undefined,
  turn: string | null,
  root: string
): ChangeSet {
  const diff = turn ? record?.turnDiffs.get(turn) : null
  if (!record || (turn && !diff)) {
    return { files: [], truncated: false, unavailable: true }
  }
  const base = record.fileLinkContext?.pathBase || root
  const changes = diff?.files ?? aggregateChatTurnDiffFiles(record)
  let turnStarts: ChangeSet['turnStarts']
  for (const key of turn ? [turn] : record.turnOrder) {
    const timestamp = record.turnMetaByKey.get(key)?.timestamp
    if (!timestamp || !record.turnDiffs.get(key)?.files.length) {
      continue
    }
    turnStarts = {
      first: Math.min(turnStarts?.first ?? timestamp, timestamp),
      last: Math.max(turnStarts?.last ?? timestamp, timestamp)
    }
  }
  const toWorkspacePath = (path: string) => {
    const absolute = resolveRuntimePath(base, path)
    return relativePathInsideRoot(root, absolute) || absolute
  }
  const files = changes.map(({ path, added, removed, edits }) => {
    const summaries = edits.map(
      ({ call, result, fileIndex }) => summarizedToolEditFiles(call, result)?.[fileIndex]
    )
    const oldPath = summaries.find((edit) => edit?.oldPath)?.oldPath
    const status =
      summaries.at(-1)?.changeKind === 'deleted'
        ? 'deleted'
        : oldPath
          ? 'renamed'
          : summaries[0]?.changeKind === 'added'
            ? 'added'
            : 'modified'
    return {
      path: toWorkspacePath(path),
      oldPath: oldPath ? toWorkspacePath(oldPath) : undefined,
      status,
      added,
      removed
    }
  })
  return {
    files,
    turnStarts,
    truncated: (diff ?? record.sessionSummary).truncated || changes.some((file) => file.truncated)
  }
}

async function loadGitChanges(
  workspace: ArchitectureWorkspace,
  commit: boolean,
  signal: AbortSignal
) {
  const status = await getRuntimeGitStatus(workspace, { includeLineStats: false, signal })
  signal.throwIfAborted()
  const { head } = status
  if (status.readError) {
    throw new Error(status.readError)
  }
  if (!commit) {
    return { head, files: status.entries, truncated: Boolean(status.didHitLimit) }
  }
  if (!head) {
    return { files: [], truncated: false, unavailable: true, head }
  }
  const comparison = await getRuntimeGitCommitCompare(workspace, head)
  if (comparison.summary.status !== 'ready') {
    throw new Error('Commit unavailable')
  }
  return {
    head,
    files: comparison.entries,
    truncated: comparison.summary.changedFiles > comparison.entries.length
  }
}

export function useArchitectureChanges(
  workspace: ArchitectureWorkspace,
  reportOpen: boolean,
  sessionContext?: ArchitectureSessionContext
) {
  const { worktreeId, isFolder } = workspace
  const t = useTranslate()
  const allRecords = useWorktreeChatTurnDiffRecords(worktreeId)
  const records = useMemo(
    () =>
      allRecords.filter(
        (record) => matchesWorkspace(record, workspace) && record.sessionSummary.fileCount > 0
      ),
    [allRecords, workspace]
  )
  const tabs = useAppStore((state) => state.unifiedTabsByWorktree[worktreeId])
  const launchDirectories = useAppStore((state) => state.structuredSessionLaunchDirectoryByTabId)
  const [selection, setSelection] = useState<Selection>(() => {
    const focus = useAppStore.getState().architectureFocus
    if (focus?.worktreeId === worktreeId) {
      return { key: chatId(focus), turn: focus.turnKey }
    }
    const preferredTabId = sessionContext?.focusedChatTabId ?? getLastFocusedChatTabId(worktreeId)
    const record = records.find((item) => item.tabId === preferredTabId) ?? records[0]
    return { key: record ? chatId(record) : isFolder ? 'overview' : 'working', turn: null }
  })
  const { key, turn } = selection
  const commit = key === 'commit'
  const isGit = commit || key === 'working'
  const record = records.find((item) => chatId(item) === key)
  const effectiveWorkspace = useMemo(
    () =>
      resolveEffectiveArchitectureWorkspace({
        workspace,
        sessionContext,
        isGit,
        scopeKey: key,
        turn,
        record,
        tabs,
        launchDirectories
      }),
    [isGit, key, launchDirectories, record, sessionContext, tabs, turn, workspace]
  )
  const effectiveScanRoot = architectureScanRoot(effectiveWorkspace)
  const [revision, refresh] = useState(0)
  const [git, setGit] = useState<GitChanges>()
  const request = useRef(0)
  const readGit = useCallback(
    async (signal: AbortSignal): Promise<GitChanges> => {
      const token = ++request.current
      const workspaceKey = effectiveWorkspace.key
      const result: GitChanges = await loadGitChanges(effectiveWorkspace, commit, signal).then(
        (value) => ({ ...value, commit, revision, workspaceKey }),
        () => ({ files: [], truncated: false, unavailable: true, commit, revision, workspaceKey })
      )
      signal.throwIfAborted()
      if (request.current === token) {
        setGit(result)
      }
      return result
    },
    [effectiveWorkspace, commit, revision]
  )
  useEffect(() => {
    if (effectiveWorkspace.isFolder) {
      return
    }
    const controller = new AbortController()
    void readGit(controller.signal).catch(() => undefined)
    return () => controller.abort()
  }, [effectiveWorkspace.isFolder, readGit])
  const gitCurrent =
    git?.workspaceKey === effectiveWorkspace.key &&
    git.commit === commit &&
    git.revision === revision
  const data = useMemo<ChangeSet | null>(() => {
    if (key === 'overview') {
      return { files: [], truncated: false }
    }
    if (isGit) {
      return gitCurrent ? git : null
    }
    return sessionChanges(record, turn, effectiveScanRoot)
  }, [key, isGit, git, gitCurrent, record, turn, effectiveScanRoot])
  const overlaps = useMemo(() => {
    if (!reportOpen || !record || records.length < 2) {
      return undefined
    }
    const overlap = buildConcurrentFileOverlap({
      currentTabId: record.tabId,
      currentSessionId: record.sessionId,
      records,
      rootPath: effectiveScanRoot
    })
    return new Map(
      overlap.files
        .filter((file) => file.currentTabFile)
        .map((file) => [file.canonicalPath, file.peerTouches.length])
    )
  }, [reportOpen, record, records, effectiveScanRoot])
  const scopes = records.map((item, index) => ({
    key: chatId(item),
    label: t('architecture.chat', 'Agent · {{name}}', {
      name: findChatDiffTabTitle(tabs ?? [], item.tabId) || String(index + 1)
    })
  }))
  if (!isFolder) {
    scopes.push(
      { key: 'working', label: t('architecture.working', 'Working tree') },
      { key: 'commit', label: t('architecture.commit', 'Latest commit') }
    )
  }
  scopes.push({ key: 'overview', label: t('architecture.overview', 'Project overview') })
  if (!scopes.some((scope) => scope.key === key)) {
    scopes.push({ key, label: t('architecture.unavailableSession', 'Session unavailable') })
  }
  const turns =
    record?.turnOrder
      .filter((id) => record.turnDiffs.has(id))
      .map((id) => {
        const meta = record.turnMetaByKey.get(id)
        return {
          key: id,
          label:
            t('architecture.turn', 'Turn {{number}}', {
              number: meta?.turnNumber ?? record.turnOrder.indexOf(id) + 1
            }) + (meta?.promptPreview ? ` · ${meta.promptPreview.slice(0, 60)}` : '')
        }
      })
      .toReversed() ?? []
  return {
    workspace: effectiveWorkspace,
    data,
    overlaps,
    turnNumber:
      record && turn
        ? (record.turnMetaByKey.get(turn)?.turnNumber ?? record.turnOrder.indexOf(turn) + 1)
        : undefined,
    sessionNumber: record ? records.indexOf(record) + 1 : undefined,
    async prepareSnapshot(signal: AbortSignal) {
      if (effectiveWorkspace.isFolder) {
        return { data, head: undefined }
      }
      const result = await readGit(signal)
      return { data: isGit ? result : data, head: result.head }
    },
    ready: effectiveWorkspace.isFolder || gitCurrent,
    selection,
    scopes,
    turns,
    setSelection,
    head: gitCurrent ? git?.head : undefined,
    isGit,
    refresh: () => refresh((value) => value + 1)
  }
}
export type ArchitectureChanges = ReturnType<typeof useArchitectureChanges>
