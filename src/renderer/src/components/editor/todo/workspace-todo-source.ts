import { detectLanguage } from '../../../../../shared/editor-language/editor-language-detect'
import {
  normalizeRuntimePathForComparison,
  relativePathInsideRoot,
  resolveRuntimePath
} from '../../../../../shared/file-access/cross-platform-path'
import { resolveSourceCopy } from '@/lib/workspace/ownership/workspace-copy-owner'
import {
  captureFileExplorerOperationGuard,
  getFileExplorerOperationOwnerFromState
} from '@/components/right-sidebar/file-explorer/navigation/file-explorer-operation-owner'
import { searchRuntimeFiles } from '@/runtime/files/search/runtime-file-search-client'
import { getRuntimeEnvironmentRevision } from '@/runtime/rpc/environment-revisions/runtime-environment-revision'
import { scheduleEditorLineReveal } from '@/store/slices/editor/focus/editor-focus-reveal'
import type { OpenFile } from '@/store/slices/editor/types/open-file'
import { useAppStore } from '@/store'
import {
  isWorkspacePanelCurrent,
  type WorkspacePanelRequest
} from '../workspace-panel/workspace-panel-state'
import {
  todosFromDraft,
  todosFromSearchMatches,
  WORKSPACE_TODO_LIMIT,
  WORKSPACE_TODO_QUERY,
  type TodoMatch
} from './workspace-todo-matches'

export type TodoFile = {
  path: string
  relativePath: string
  matches: TodoMatch[]
  truncated?: boolean
}

export function createWorkspaceTodoSource(request: WorkspacePanelRequest, root: string) {
  const state = useAppStore.getState()
  const { worktreeId, hostId } = request
  const owner = getFileExplorerOperationOwnerFromState(state, worktreeId, hostId)
  const guard = captureFileExplorerOperationGuard(worktreeId, owner)
  const route = guard.route
  const environmentId = route.target.kind === 'environment' ? route.target.environmentId : null
  const pairingRevision = environmentId ? getRuntimeEnvironmentRevision(environmentId) : undefined

  function current() {
    try {
      guard.assertCurrent()
      return (
        isWorkspacePanelCurrent(request) &&
        useAppStore.getState().getKnownWorktreeById(worktreeId, hostId)?.path === root
      )
    } catch {
      return false
    }
  }

  function owns(file: OpenFile, state: ReturnType<typeof useAppStore.getState>) {
    if (file.worktreeId !== worktreeId) {
      return false
    }
    const copy = resolveSourceCopy(state, worktreeId, file)
    return (
      copy.kind === 'resolved' &&
      copy.owner.at === route.expectedExecutionHostId &&
      (copy.owner.endpoint.kind === 'environment' ? copy.owner.endpoint.environmentId : null) ===
        environmentId
    )
  }

  return {
    root,
    current,
    owns,
    async scan(signal: AbortSignal) {
      if (!current()) {
        return null
      }
      const results = await searchRuntimeFiles(
        {
          ...route,
          worktreeId,
          worktreePath: root,
          expectedEnvironmentPairingRevision: pairingRevision
        },
        {
          query: WORKSPACE_TODO_QUERY,
          rootPath: root,
          caseSensitive: true,
          useRegex: true,
          maxResults: WORKSPACE_TODO_LIMIT
        },
        signal
      )
      if (!current()) {
        return null
      }
      return {
        truncated: results.truncated,
        files: results.files.flatMap((file): TodoFile[] => {
          const path = resolveRuntimePath(root, file.relativePath)
          const relativePath = relativePathInsideRoot(root, path)
          const matches = todosFromSearchMatches(file.matches)
          return relativePath && matches.length ? [{ path, relativePath, matches }] : []
        })
      }
    },
    async open(file: TodoFile, match: TodoMatch) {
      if (!current()) {
        return
      }
      const state = useAppStore.getState()
      const opened = state.openFile(
        {
          filePath: file.path,
          relativePath: file.relativePath,
          worktreeId,
          runtimeEnvironmentId: environmentId,
          language: detectLanguage(file.relativePath),
          mode: 'edit'
        },
        {
          executionHostId: hostId,
          suppressActiveRuntimeFallback: !environmentId,
          focusEditor: true,
          requireSelectionForResult: true
        }
      )
      const id = typeof opened === 'string' ? opened : await opened
      if (!id || !current()) {
        return
      }
      const latest = useAppStore.getState()
      const view = latest.openFiles.find((candidate) => candidate.id === id)
      if (view && owns(view, latest)) {
        scheduleEditorLineReveal(useAppStore.getState, view.filePath, match.line, match.column, id)
      }
    }
  }
}

export function mergeWorkspaceTodoDrafts(
  files: readonly TodoFile[],
  source: ReturnType<typeof createWorkspaceTodoSource>,
  views: readonly OpenFile[],
  drafts: Readonly<Record<string, string | undefined>>
): TodoFile[] {
  const state = useAppStore.getState()
  const byPath = new Map(files.map((file) => [normalizeRuntimePathForComparison(file.path), file]))
  const buffers = new Map<string, { file: OpenFile; text: string } | null>()
  for (const file of views) {
    const text = drafts[file.id]
    if (
      file.mode !== 'edit' ||
      file.isUntitled ||
      text === undefined ||
      !source.owns(file, state)
    ) {
      continue
    }
    const path = normalizeRuntimePathForComparison(file.filePath)
    const existing = buffers.get(path)
    buffers.set(path, existing === undefined || existing?.text === text ? { file, text } : null)
  }
  for (const [path, buffer] of buffers) {
    byPath.delete(path)
    if (buffer) {
      const relativePath = relativePathInsideRoot(source.root, buffer.file.filePath)
      const matches = todosFromDraft(buffer.text, WORKSPACE_TODO_LIMIT + 1)
      if (relativePath && matches.length) {
        byPath.set(path, {
          path: buffer.file.filePath,
          relativePath,
          matches: matches.slice(0, WORKSPACE_TODO_LIMIT),
          truncated: matches.length > WORKSPACE_TODO_LIMIT
        })
      }
    }
  }
  return [...byPath.values()].sort((a, b) => a.relativePath.localeCompare(b.relativePath))
}
