import { authorityKey } from '../../../../../shared/execution-host/host-authority'
import { relativePathInsideRoot } from '../../../../../shared/file-access/cross-platform-path'
import { stripHiddenPromptCharacters } from '../../../../../shared/text/prompt-hidden-characters'
import {
  EditorContextData,
  EDITOR_CONTEXT_FILE_LIMIT,
  EDITOR_CONTEXT_PROBLEM_LIMIT,
  type EditorContextPayload,
  type EditorContextScope
} from '../../../../../shared/rpc-contract/editor/editor-context'
import { useAppStore } from '@/store'
import { resolveSourceCopy } from '@/lib/workspace/ownership/workspace-copy-owner'
import { useEditorFileProblems } from '../codemirror/editor-file-problems'
import { currentSourceFile, visibleEditor, type EditorAgentSource } from './editor-agent-source'
import { MAX_EDITOR_SELECTION, editorExcerpt } from './editor-selection'

function readScope(
  source: EditorAgentSource,
  scope: EditorContextScope
): EditorContextPayload | null {
  const state = useAppStore.getState()
  const active = currentSourceFile(source, state)
  if (!active || !visibleEditor(source)) {
    return null
  }
  if (scope === 'files') {
    const files: Extract<EditorContextPayload, { scope: 'files' }>['files'] = []
    for (const file of state.openFiles) {
      if (
        file.worktreeId !== source.worktreeId ||
        file.mode !== 'edit' ||
        file.isUntitled ||
        file.externalSshTargetId ||
        file.liveTail
      ) {
        continue
      }
      const copy = resolveSourceCopy(state, source.worktreeId, file)
      const path = relativePathInsideRoot(source.root, file.filePath)
      if (!path || copy.kind !== 'resolved' || authorityKey(copy.owner) !== source.owner) {
        continue
      }
      if (files.length === EDITOR_CONTEXT_FILE_LIMIT) {
        return { scope, files, truncated: true }
      }
      files.push({ path, dirty: file.isDirty, language: file.language })
    }
    return { scope, files, truncated: false }
  }
  const file = {
    path: source.relativePath,
    dirty: active.isDirty,
    language: source.getContext().language
  }
  if (scope === 'selection') {
    const { doc, selection } = source.view.state
    const range = selection.main
    if (
      range.empty ||
      selection.ranges.length !== 1 ||
      range.to - range.from > MAX_EDITOR_SELECTION
    ) {
      return null
    }
    return { scope, file, selection: editorExcerpt(doc, range) }
  }
  const problems = useEditorFileProblems.getState().reports[source.viewId]?.problems ?? []
  return {
    scope,
    file,
    truncated: problems.length > EDITOR_CONTEXT_PROBLEM_LIMIT,
    diagnostics: problems
      .slice(0, EDITOR_CONTEXT_PROBLEM_LIMIT)
      .map(({ line, column, diagnostic }) => ({
        line,
        column,
        severity: diagnostic.severity,
        message: diagnostic.message.slice(0, 1000),
        source: diagnostic.source?.slice(0, 128)
      }))
  }
}

export function captureEditorContext(source: EditorAgentSource, scope: EditorContextScope) {
  const snapshot = EditorContextData.safeParse(readScope(source, scope))
  if (!snapshot.success || stripHiddenPromptCharacters(JSON.stringify(snapshot.data)).removed) {
    return null
  }
  return snapshot.data
}
