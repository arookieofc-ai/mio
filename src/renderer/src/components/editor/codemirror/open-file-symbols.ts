import type { EditorState } from '@codemirror/state'
import type { Completion, CompletionContext, CompletionSource } from '@codemirror/autocomplete'
import { completeAnyWord, completeFromList } from '@codemirror/autocomplete'
import { useAppStore } from '@/store'
import type { OpenFile } from '@/store/slices/editor/types/open-file'
import { getRuntimeEnvironmentRevision } from '@/runtime/rpc/environment-revisions/runtime-environment-revision'
import { editorSourceWorkspace } from '@/lib/editor/file-operations/editor-source-location'
import type { OpenIdeaEditorContext } from './openidea-editor-route'
import { relativePathInsideRoot } from '../../../../../shared/file-access/cross-platform-path'
import { localSourceIndex } from './local-source-index'
import { sourceSyntaxLanguage } from './source-syntax-inspection'
import { openIdeaOffset, posToLineCol, wordAtPosition } from './openidea-text-position'

type Declaration = { name: string; kind: string; line: number; column: number }
type CachedSymbols = { file: OpenFile; scope: string; symbols: Declaration[] }
const files = new Map<string, CachedSymbols>()

function scopeKey(ctx: OpenIdeaEditorContext, state: EditorState) {
  const workspace = editorSourceWorkspace(ctx)
  const language = sourceSyntaxLanguage(state)
  if (!language || !workspace || !relativePathInsideRoot(workspace.root, ctx.filePath)) {
    return
  }
  const { root, worktreeId, target } = workspace
  const host = target.kind === 'environment' ? target.environmentId : null
  const revision = host ? getRuntimeEnvironmentRevision(host) : null
  if (revision === undefined) {
    return
  }
  return JSON.stringify([host, revision, worktreeId, root, language])
}

export function forgetFileSymbols(fileId: string) {
  files.delete(fileId)
}

export function cacheFileSymbols(
  ctx: OpenIdeaEditorContext & { fileId: string },
  state: EditorState
) {
  const scope = scopeKey(ctx, state)
  const file = useAppStore.getState().openFiles.find((item) => item.id === ctx.fileId)
  if (
    !scope ||
    file?.mode !== 'edit' ||
    file.filePath !== ctx.filePath ||
    file.externalMutation ||
    file.pendingOwnerMigration
  ) {
    return
  }
  const symbols = localSourceIndex(state)
    ?.roots.slice(0, 128)
    .map(({ name, kind, declaration }) => ({
      name,
      kind,
      ...posToLineCol(state.doc, declaration)
    }))
  files.delete(file.id)
  if (!symbols?.length) {
    return
  }
  files.set(file.id, { file, scope, symbols })
  if (files.size > 64) {
    files.delete(files.keys().next().value!)
  }
}

function* otherFiles(ctx: OpenIdeaEditorContext, state: EditorState) {
  const scope = scopeKey(ctx, state)
  if (!scope) {
    return
  }
  const open = new Set(useAppStore.getState().openFiles)
  for (const entry of files.values()) {
    if (!open.has(entry.file)) {
      files.delete(entry.file.id)
    } else if (entry.scope === scope && entry.file.filePath !== ctx.filePath) {
      yield entry
    }
  }
}

export async function localCompletions(
  ctx: OpenIdeaEditorContext,
  context: CompletionContext,
  from: number
) {
  const { state, pos } = context
  const sources = state.languageDataAt<CompletionSource | readonly (string | Completion)[]>(
    'autocomplete',
    pos
  )
  const results = await Promise.allSettled(
    [...sources, completeAnyWord].map(async (source) =>
      typeof source === 'function' ? source(context) : completeFromList(source)(context)
    )
  )
  if (context.aborted) {
    return null
  }
  const options = new Map<string, Completion>()
  for (const result of results) {
    if (result.status !== 'fulfilled' || result.value?.from !== from) {
      continue
    }
    for (const item of result.value.options) {
      if (!options.has(item.label)) {
        options.set(item.label, item)
      }
    }
  }
  const typed = state.sliceDoc(from, pos)
  const prefix = typed.toLowerCase()
  for (const { name, kind } of localSourceIndex(state)?.roots ?? []) {
    if (name !== typed && name.toLowerCase().startsWith(prefix) && !options.get(name)?.apply) {
      options.set(name, { label: name, type: kind })
    }
  }
  for (const { file, symbols } of otherFiles(ctx, state)) {
    for (const { name, kind } of symbols) {
      if (!options.has(name) && name.toLowerCase().startsWith(prefix)) {
        options.set(name, { label: name, type: kind, detail: file.relativePath, boost: -5 })
      }
    }
    if (options.size >= 512) {
      break
    }
  }
  return options.size
    ? { from, options: [...options.values()], validFor: /^[\p{L}\p{N}\p{M}_$]*$/u }
    : null
}

export function localDefinition(
  ctx: OpenIdeaEditorContext,
  state: EditorState,
  line: number,
  column: number
) {
  const pos = openIdeaOffset(state.doc, { line: line - 1, col: column - 1 })
  const word = pos === null ? null : wordAtPosition(state.doc, pos)
  const workspace = editorSourceWorkspace(ctx)
  if (
    !word ||
    !workspace ||
    !scopeKey(ctx, state) ||
    state.sliceDoc(Math.max(0, word.from - 1), word.from) === '.'
  ) {
    return null
  }
  const matches: { filePath: string; line: number; column: number }[] = []
  for (const root of localSourceIndex(state)?.roots ?? []) {
    if (root.name === word.text) {
      if (root.declaration === word.from) {
        return null
      }
      matches.push({ filePath: ctx.filePath, ...posToLineCol(state.doc, root.declaration) })
    }
  }
  if (!matches.length) {
    for (const { file, symbols } of otherFiles(ctx, state)) {
      for (const symbol of symbols) {
        if (symbol.name === word.text) {
          matches.push({ filePath: file.filePath, line: symbol.line, column: symbol.column })
        }
      }
    }
  }
  if (matches.length !== 1) {
    return null
  }
  const match = matches[0]
  return {
    source: 'fallback' as const,
    serverId: null,
    locations: [
      {
        ...match,
        workspace,
        endLine: match.line,
        endColumn: match.column + word.text.length,
        preview: null,
        symbolName: word.text
      }
    ]
  }
}
