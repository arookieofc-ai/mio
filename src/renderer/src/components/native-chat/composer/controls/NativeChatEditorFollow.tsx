// @protected-copy scope=file
import { useCallback, useMemo } from 'react'
import { FileCode2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { TextTooltip } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import { basename } from '@/lib/path'
import { resolveSourceCopy } from '@/lib/workspace/ownership/workspace-copy-owner'
import { authorityKey } from '../../../../../../shared/execution-host/host-authority'
import { relativePathInsideRoot } from '../../../../../../shared/file-access/cross-platform-path'
import { stripHiddenPromptCharacters } from '../../../../../../shared/text/prompt-hidden-characters'
import { formatFileLinkLocation } from '../../../../../../shared/file-links/file-link-location'
import { FILE_LINK_CONTEXT_INPUT_KEYS } from '../../links/actions/native-chat-file-link-context'
import { useNativeChatViewGuard } from '../../pane/ownership/native-chat-view-memory'
import {
  createNativeChatComposerWorkspaceSelector,
  type NativeChatComposerWorkspaceTarget
} from './native-chat-composer-workspace'
import {
  currentSourceFile,
  findAgentEditor,
  useEditorAgentViews
} from '../../../editor/agent/editor-agent-source'
import type { AppState } from '@/store/types'
import type { ExecutionHostId } from '../../../../../../shared/execution-host/execution-host'

function activeEditorFile(state: AppState, worktreeId: string, hostId: ExecutionHostId) {
  if (state.activeWorktreeId !== worktreeId) {
    return
  }
  const id = state.activeFileIdByWorktree[worktreeId] ?? state.activeFileId
  const file = state.openFiles.find((item) => item.id === id && item.worktreeId === worktreeId)
  if (
    !file ||
    file.mode !== 'edit' ||
    file.liveTail ||
    file.isUntitled ||
    file.externalSshTargetId
  ) {
    return
  }
  const resource = resolveSourceCopy(state, worktreeId, file)
  const active = resolveSourceCopy(state, worktreeId, 'selection')
  if (
    resource.kind !== 'resolved' ||
    active.kind !== 'resolved' ||
    authorityKey(resource.owner) !== hostId ||
    authorityKey(active.owner) !== hostId
  ) {
    return
  }
  const root = state.getKnownWorktreeById(worktreeId, hostId)?.path
  const path = root && relativePathInsideRoot(root, file.filePath)
  return path ? { file, path } : undefined
}

export function useEditorFollow(
  scope: string,
  tabId: string,
  target: NativeChatComposerWorkspaceTarget | undefined,
  available: boolean
) {
  const [enabled, setEnabled, read] = useNativeChatViewGuard(`follow-editor:${scope}`, false)
  const { worktreeId, runtimeEnvironmentId } = target ?? {}
  const structured = Boolean(target)
  const select = useMemo(
    () =>
      createNativeChatComposerWorkspaceSelector(
        tabId,
        structured ? { worktreeId, runtimeEnvironmentId: runtimeEnvironmentId ?? null } : undefined
      ),
    [tabId, structured, worktreeId, runtimeEnvironmentId]
  )
  const append = useCallback(
    (text: string) => {
      if (!available || !read() || text.trimStart().startsWith('/')) {
        return text
      }
      const state = useAppStore.getState()
      const { worktreeId: id, hostId } = select(state)
      const active = id && hostId ? activeEditorFile(state, id, hostId) : undefined
      if (!id || !hostId || !active) {
        return text
      }
      const { file, path } = active
      const source = findAgentEditor(useEditorAgentViews.getState(), id, hostId, file.id)
      if (source && !currentSourceFile(source)) {
        return text
      }
      const view = source?.view
      const cursor = view?.state.selection.main.head
      const row = view && cursor !== undefined ? view.state.doc.lineAt(cursor) : undefined
      const location = formatFileLinkLocation({
        pathText: path,
        line: row?.number ?? state.editorCursorLine[file.id] ?? 1,
        column: row && cursor !== undefined ? cursor - row.from + 1 : undefined
      })
      const safe = stripHiddenPromptCharacters(location).text.replace(/[\r\n\u2028\u2029]/gu, ' ')
      return `${text}\n\n> Editor: ${safe}${file.isDirty ? ' (unsaved)' : ''}`
    },
    [available, read, select]
  )
  return { enabled, setEnabled, append }
}

function createActiveEditorPathSelector(worktreeId: string, hostId: ExecutionHostId) {
  let inputs: unknown[] | undefined
  let path: string | undefined
  return (state: AppState) => {
    const next = [
      state.openFiles,
      state.activeFileIdByWorktree[worktreeId],
      state.activeFileId,
      ...FILE_LINK_CONTEXT_INPUT_KEYS.map((key) => state[key])
    ]
    if (!inputs || next.some((value, index) => value !== inputs?.[index])) {
      inputs = next
      path = activeEditorFile(state, worktreeId, hostId)?.path
    }
    return path
  }
}

export function NativeChatEditorFollow({
  worktreeId,
  hostId,
  follow
}: {
  worktreeId: string
  hostId: ExecutionHostId
  follow: ReturnType<typeof useEditorFollow>
}) {
  const t = useTranslate()
  const selectPath = useMemo(
    () => createActiveEditorPathSelector(worktreeId, hostId),
    [worktreeId, hostId]
  )
  const path = useAppStore(selectPath)
  if (!path && !follow.enabled) {
    return null
  }
  const title = t(
    'editorAgent.follow',
    'Follow current file · Include only the path and cursor on send'
  )
  return (
    <TextTooltip text={path ? `${title}\n${path}` : title}>
      <Button
        type="button"
        size="xs"
        variant={follow.enabled ? 'secondary' : 'ghost'}
        aria-label={title}
        aria-pressed={follow.enabled}
        className="h-5.5 min-w-6 max-w-36 shrink"
        onClick={() => follow.setEnabled((value) => !value)}
      >
        <FileCode2 className="size-3 shrink-0" />
        {follow.enabled && (
          <span className="truncate text-2xs">
            {path ? basename(path) : t('editorAgent.noFile', 'No active file')}
          </span>
        )}
      </Button>
    </TextTooltip>
  )
}
