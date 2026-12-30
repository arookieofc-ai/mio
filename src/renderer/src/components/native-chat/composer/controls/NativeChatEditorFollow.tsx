// @protected-copy scope=file
import { useCallback, useMemo, useState, useSyncExternalStore } from 'react'
import { Check, CodeXml, FileCode2, Plus, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { editorCodeWindow } from '../../../editor/agent/editor-code-window'
import {
  editorExcerpt,
  editorReference,
  MAX_EDITOR_SELECTION
} from '../../../editor/agent/editor-selection'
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
  useCurrentSourceFile,
  useEditorAgentViews,
  visibleEditor,
  type EditorAgentSource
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

type FollowMode = 'off' | 'location' | 'code'
type ActiveFile = NonNullable<ReturnType<typeof activeEditorFile>>

function editorAttachment(
  active: ActiveFile,
  source: EditorAgentSource | undefined,
  fallbackLine: number,
  mode: FollowMode,
  editor = source?.view.state
) {
  const { file, path } = active
  const cursor = editor?.selection.main.head
  const row = editor && cursor !== undefined ? editor.doc.lineAt(cursor) : undefined
  const line = row?.number ?? fallbackLine
  const location = formatFileLinkLocation({
    pathText: path,
    line,
    column: row && cursor !== undefined ? cursor - row.from + 1 : undefined
  })
  const safe = stripHiddenPromptCharacters(location).text.replace(/[\r\n\u2028\u2029]/gu, ' ')
  const position = `> Editor: ${safe}${file.isDirty ? ' (unsaved)' : ''}`
  if (mode === 'code' && source && editor && visibleEditor(source)) {
    const { selection, doc } = editor
    const range = selection.main.empty
      ? editorCodeWindow(doc, selection.main.head, selection.main.head)
      : selection.main
    if (
      selection.ranges.length === 1 &&
      range.to > range.from &&
      range.to - range.from <= MAX_EDITOR_SELECTION
    ) {
      const excerpt = editorExcerpt(doc, range)
      const { quote } = editorReference(source, file.isDirty, excerpt)
      if (!stripHiddenPromptCharacters(quote).removed) {
        const token = quote.trimEnd()
        return { line, text: `${position}\n${token}`, token }
      }
    }
  }
  return { line, text: position, token: undefined }
}

export function useEditorFollow(
  scope: string,
  tabId: string,
  target: NativeChatComposerWorkspaceTarget | undefined,
  available: boolean
) {
  const [mode, setMode, read] = useNativeChatViewGuard<FollowMode>(`editor-context:${scope}`, 'off')
  const { worktreeId, runtimeEnvironmentId, pendingCreationId } = target ?? {}
  const structured = Boolean(target)
  const select = useMemo(
    () =>
      createNativeChatComposerWorkspaceSelector(
        tabId,
        structured
          ? { worktreeId, runtimeEnvironmentId: runtimeEnvironmentId ?? null, pendingCreationId }
          : undefined
      ),
    [tabId, structured, worktreeId, runtimeEnvironmentId, pendingCreationId]
  )
  const append = useCallback(
    (text: string) => {
      const current = read()
      if (!available || current === 'off' || text.trimStart().startsWith('/')) {
        return text
      }
      const state = useAppStore.getState()
      const { worktreeId: id, hostId } = select(state)
      const active = id && hostId ? activeEditorFile(state, id, hostId) : undefined
      if (!id || !hostId || !active) {
        return text
      }
      const { file } = active
      const source = findAgentEditor(useEditorAgentViews.getState(), id, hostId, file.id)
      if (source && !currentSourceFile(source)) {
        return text
      }
      const attachment = editorAttachment(
        active,
        source,
        state.editorCursorLine[file.id] ?? 1,
        current
      )
      if (attachment.token && text.includes(attachment.token)) {
        return text
      }
      return `${text}\n\n${attachment.text}`
    },
    [available, read, select]
  )
  return { mode, setMode, append }
}

function createActiveEditorSelector(worktreeId: string, hostId: ExecutionHostId) {
  let inputs: unknown[] | undefined
  let active: ActiveFile | undefined
  return (state: AppState) => {
    const next = [
      state.openFiles,
      state.activeFileIdByWorktree[worktreeId],
      state.activeFileId,
      ...FILE_LINK_CONTEXT_INPUT_KEYS.map((key) => state[key])
    ]
    if (!inputs || next.some((value, index) => value !== inputs?.[index])) {
      inputs = next
      const file = activeEditorFile(state, worktreeId, hostId)
      if (file?.file !== active?.file || file?.path !== active?.path) {
        active = file
      }
    }
    return active
  }
}

const detached = () => () => {}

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
  const [open, setOpen] = useState(false)
  const select = useMemo(() => createActiveEditorSelector(worktreeId, hostId), [worktreeId, hostId])
  const active = useAppStore(select)
  const enabled = follow.mode !== 'off'
  const source = useEditorAgentViews((state) =>
    active && open ? findAgentEditor(state, worktreeId, hostId, active.file.id) : undefined
  )
  const fallbackLine = useAppStore((state) => active && state.editorCursorLine[active.file.id])
  const file = useCurrentSourceFile(source)
  const editor = useSyncExternalStore(
    source?.ranges.subscribe ?? detached,
    () => source?.view.state
  )
  const preview = useMemo(() => {
    if (!active || (source && (!editor || !file))) {
      return
    }
    return editorAttachment(active, source, fallbackLine ?? 1, follow.mode, editor)
  }, [active, source, file, fallbackLine, follow.mode, editor])
  if (!active && !enabled) {
    return null
  }
  const title = t('editorAgent.context', 'Editor context')
  const none = t('editorAgent.noFile', 'No active file')
  const options = {
    off: t('editorAgent.off', 'Off'),
    location: t('editorAgent.location', 'File and cursor'),
    code: t('editorAgent.code', 'Selection or nearby code')
  }
  const summary = active && preview ? `${basename(active.path)}:${preview.line}` : none
  return (
    <div
      className="flex min-w-0 max-w-44 items-center rounded-md data-[active=true]:bg-secondary"
      data-active={enabled}
    >
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            className="h-5.5 min-w-6 shrink"
            aria-label={`${title} · ${options[follow.mode]} · ${summary}`}
          >
            {enabled ? follow.mode === 'code' ? <CodeXml /> : <FileCode2 /> : <Plus />}
            <span className="truncate text-2xs">{summary}</span>
          </Button>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          side="top"
          collisionPadding={8}
          wheelScroll
          aria-label={title}
          className="w-80 max-w-[90vw]"
        >
          <div className="scrollbar-sleek max-h-[var(--radix-popover-content-available-height)] overflow-auto p-1">
            <div
              className="truncate px-2 py-1.5 font-mono text-xs text-muted-foreground"
              title={active?.path}
            >
              {active?.path ?? none}
            </div>
            {(['off', 'location', 'code'] as const).map((mode) => (
              <Button
                type="button"
                variant="ghost-inset"
                size="menu"
                key={mode}
                className="w-full justify-start"
                aria-pressed={follow.mode === mode}
                onClick={() => follow.setMode(mode)}
              >
                <Check className={follow.mode === mode ? 'size-3.5' : 'invisible size-3.5'} />
                {options[mode]}
              </Button>
            ))}
            {enabled && preview && (
              <div className="mt-1 space-y-1 border-t border-border p-2 text-xs">
                <p className="text-muted-foreground">
                  {follow.mode === 'code' && !preview.token
                    ? t('editorAgent.locationOnly', 'Only the file and cursor are available.')
                    : t('editorAgent.onSend', 'Included with each message in this chat')}
                </p>
                <pre className="scrollbar-sleek max-h-44 overflow-auto whitespace-pre-wrap break-words rounded-md bg-muted p-2 font-mono text-chat-code">
                  {preview.text}
                </pre>
              </div>
            )}
          </div>
        </PopoverContent>
      </Popover>
      {enabled && (
        <Button
          type="button"
          size="icon-xs"
          variant="ghost"
          className="size-5"
          aria-label={t('editorAgent.unfollow', 'Stop following the editor')}
          onClick={() => follow.setMode('off')}
        >
          <X />
        </Button>
      )}
    </div>
  )
}
