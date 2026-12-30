import {
  acceptCompletion,
  closeCompletion,
  pickedCompletion,
  snippet,
  type Completion,
  type CompletionContext,
  type CompletionResult
} from '@codemirror/autocomplete'
import { Transaction, type Text } from '@codemirror/state'
import { isolateHistory } from '@codemirror/commands'
import type { EditorView } from '@codemirror/view'
import { translate } from '@/i18n/i18n'
import { useCodeIntelligenceStore } from '@/store/code-intelligence/use-code-intelligence-store'
import { sendOpenIdeaDocument } from './openidea-document-rpc'
import { currentLanguageServiceMode } from './language-service-activity'
import { documentEditOffset, documentTextChanges } from './openidea-text-edits'
import type { OpenIdeaCompletion } from '../../../../../shared/rpc-contract/editor/openidea-params'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import {
  createEditorRouteResolver,
  type OpenIdeaEditorContext,
  type OpenIdeaRoute
} from './openidea-editor-route'
import type { OpenIdeaEditorDocument } from './openidea-editor-document'
import { withCompletionDocumentation } from './editor-documentation-source'
import { lspSnippetToCm, lspSnippetToPlainWithCaret, snippetVariables } from './openidea-snippet'

let replacingIn: EditorView | undefined

export function replaceWithCompletion(view: EditorView): boolean {
  replacingIn = view
  try {
    return acceptCompletion(view)
  } finally {
    replacingIn = undefined
  }
}

function insertCandidate(
  view: EditorView,
  completion: Completion,
  item: OpenIdeaCompletion,
  doc: Text,
  file: string,
  from: number,
  to: number,
  replace: boolean,
  typeAhead?: { length: number; caret: number }
) {
  const start = item.replaceRange ? documentEditOffset(doc, item.replaceRange.start) : from
  let end = item.replaceRange ? documentEditOffset(doc, item.replaceRange.end) : to
  if (replace && item.replaceRangeTab) {
    end = Math.max(end, documentEditOffset(doc, item.replaceRangeTab.end))
  } else if (replace) {
    const line = doc.lineAt(end)
    const suffix = doc.sliceString(end, line.to).match(/^[\p{L}\p{N}\p{M}_$]+/u)
    end += suffix?.[0].length ?? 0
  }
  const typed = typeAhead?.length ?? 0
  if (typed && (to < start || to > end)) {
    return
  }
  const extra = documentTextChanges(doc, item.additionalEdits)
  if (end < start || extra.some((edit) => edit.from < end && edit.to > start)) {
    throw new Error(
      translate('ideDocument.invalidRange', 'The provider returned an invalid edit range.')
    )
  }
  const afterImports = view.state.update({
    changes: extra.map((edit) =>
      typed && edit.from >= to && edit.to > start
        ? { ...edit, from: edit.from + typed, to: edit.to + typed }
        : edit
    )
  })
  const left = afterImports.changes.mapPos(start, 1)
  const right = Math.max(left, afterImports.changes.mapPos(end + typed, -1))
  const vars = snippetVariables(file.replaceAll('\\', '/'))
  const annotations = [
    pickedCompletion.of(completion),
    Transaction.userEvent.of('input.complete'),
    isolateHistory.of('full')
  ]
  if (item.isSnippet && !typed) {
    snippet(lspSnippetToCm(item.insertText, vars))(
      {
        state: afterImports.state,
        dispatch: (tr) =>
          view.dispatch({
            changes: afterImports.changes.compose(tr.changes),
            selection: tr.selection,
            effects: tr.effects,
            scrollIntoView: true,
            annotations
          })
      },
      completion,
      left,
      right
    )
    return
  }
  const text = item.isSnippet
    ? lspSnippetToPlainWithCaret(item.insertText, vars).text
    : item.insertText
  const replacement = afterImports.state.changes({
    from: left,
    to: right,
    insert: text + view.state.sliceDoc(to, to + typed)
  })
  view.dispatch({
    changes: afterImports.changes.compose(replacement),
    selection: { anchor: left + text.length + (typeAhead?.caret ?? 0) },
    annotations
  })
}

function toOption(
  item: OpenIdeaCompletion,
  doc: Text,
  file: string,
  resolve?: () => Promise<OpenIdeaCompletion | null>
): Completion {
  let ready: OpenIdeaCompletion | undefined
  let pending: Promise<OpenIdeaCompletion> | undefined
  const load = () => {
    pending ??= Promise.resolve(resolve?.())
      .catch(() => null)
      .then((result) => {
        ready = result ?? item
        return ready
      })
    return pending
  }
  const option: Completion = {
    label: item.filterText || item.label,
    displayLabel: item.filterText && item.filterText !== item.label ? item.label : undefined,
    sortText: item.sortText ?? undefined,
    detail: item.detail ?? undefined,
    type: item.kind ?? 'text',
    apply(view, completion, from, to) {
      if (view.state.doc !== doc || view.state.readOnly) {
        return
      }
      const replace = replacingIn === view
      const insert = (
        candidate: OpenIdeaCompletion,
        typeAhead?: { length: number; caret: number }
      ) => {
        try {
          insertCandidate(view, completion, candidate, doc, file, from, to, replace, typeAhead)
        } catch (error) {
          useCodeIntelligenceStore.getState().showStatusHint({
            text: error instanceof Error ? error.message : String(error),
            tone: 'warning'
          })
        }
      }
      if (!resolve || ready) {
        insert(ready ?? item)
        return
      }
      const selection = view.state.selection
      closeCompletion(view)
      void load().then((resolved) => {
        if (!view.dom.isConnected || view.state.readOnly) {
          return
        }
        const now = view.state.doc
        if (now === doc && view.state.selection.eq(selection)) {
          insert(resolved)
          return
        }
        // Preserve text typed at the caret while the execution host was resolving the selection.
        const typed = now.length - doc.length
        const caret = view.state.selection.main
        if (
          typed > 0 &&
          selection.ranges.length === 1 &&
          selection.main.empty &&
          selection.main.head === to &&
          view.state.selection.ranges.length === 1 &&
          caret.empty &&
          caret.head >= to &&
          caret.head <= to + typed &&
          doc.slice(0, to).eq(now.slice(0, to)) &&
          doc.slice(to).eq(now.slice(to + typed))
        ) {
          insert(resolved, { length: typed, caret: caret.head - to })
        }
      })
    }
  }
  if (!resolve && !item.documentation?.value) {
    return option
  }
  return withCompletionDocumentation(option, async () => {
    const resolved = await load()
    if (resolved.documentation?.value) {
      return resolved.documentation
    }
    return item.documentation?.value
      ? item.documentation
      : resolved.detail
        ? { kind: 'plaintext', value: resolved.detail }
        : null
  })
}

export function createOpenIdeaCompletionSource(document?: OpenIdeaEditorDocument) {
  const resolve = document?.resolve ?? createEditorRouteResolver()
  return async (
    ctx: OpenIdeaEditorContext,
    context: CompletionContext,
    from: number,
    trigger: string | null
  ): Promise<
    CompletionResult | 'legacy' | { unavailable: OpenIdeaRoute; allowNative: boolean } | null
  > => {
    const route = await resolve(ctx, context.state.doc.length)
    if (!route || route === 'legacy' || context.aborted) {
      return route === 'legacy' ? route : null
    }
    const { target, worktree, relativePath } = route
    const fallback = target.kind === 'local' ? 'legacy' : null
    const line = context.state.doc.lineAt(context.pos)
    const pos = { line: line.number - 1, col: context.pos - line.from }
    const liveDocument = route.documentProtocol === 1 ? document : undefined
    const doc = context.state.doc
    let live = await liveDocument?.complete(doc, pos, trigger)
    if (
      liveDocument &&
      !liveDocument.hasLoadedSemantics &&
      live?.items.length === 0 &&
      !context.aborted &&
      trigger === '.' &&
      pos.col >= 2 &&
      /\.[cm]?[jt]sx?$/i.test(ctx.filePath)
    ) {
      // During TypeScript startup the receiver's hover reports whether imports are still loading.
      const receiver = { line: pos.line, col: pos.col - 2 }
      if (
        (await liveDocument.waitForSemantics(doc, receiver).catch(() => false)) &&
        !context.aborted
      ) {
        live = await liveDocument.complete(doc, pos, trigger)
      }
    }
    if (live?.unavailable) {
      return {
        unavailable: route,
        allowNative: live.unavailable === 'languageServer' && target.kind === 'local'
      }
    }
    const items =
      live?.items ??
      (await callRuntimeRpc<OpenIdeaCompletion[]>(
        target,
        'editor.complete',
        {
          worktree,
          relativePath,
          mode: currentLanguageServiceMode(),
          text: context.state.doc.toString(),
          pos
        },
        { wake: false }
      ).catch(() => null))
    if (!items) {
      return fallback
    }
    const list = live?.list
    const lease = list !== undefined ? await liveDocument?.editTarget(doc) : null
    const resolveItem = async (index: number) => {
      if (!lease || list === undefined || !lease.isCurrent()) {
        return null
      }
      const reply = await sendOpenIdeaDocument(lease.route, {
        kind: 'resolveCompletion',
        handle: lease.handle,
        version: lease.version,
        list,
        index
      })
      return reply.kind === 'resolvedCompletion' && (await lease.isOwnerCurrent())
        ? reply.item
        : null
    }
    return !context.aborted && items.length
      ? {
          from,
          options: items.map((item, index) =>
            toOption(
              item,
              doc,
              ctx.filePath,
              item.canResolve && lease ? () => resolveItem(index) : undefined
            )
          )
        }
      : null
  }
}
