import type { FileRangeEnd } from '../../../../../shared/file-links/file-link-location'
import { EditorState, Text, type EditorStateConfig } from '@codemirror/state'
import { historyField, redoDepth, undoDepth } from '@codemirror/commands'
import type { EditorView } from '@codemirror/view'
import { stripByteOrderMark } from '../../../../../shared/text/byte-order-mark'
import { initialFileFormat } from './codemirror-file-format'
import { workspaceHistoryMarkerField } from './workspace-edit-history-markers'
import {
  codeMirrorHistoryCache,
  scrollTopCache,
  setWithLRU,
  type CodeMirrorHistoryOwner
} from '../model-lifetime/retention/editor-view-state-cache'

type SavedCodeMirrorSelection = {
  anchor: number
  head: number
}

const codemirrorSelectionCache = new Map<string, SavedCodeMirrorSelection>()

function historyCacheKey(owner: CodeMirrorHistoryOwner): string {
  return JSON.stringify([owner.fileId, owner.fileKey, owner.viewStateKey])
}

export function retainCodeMirrorHistory(state: EditorState, owner: CodeMirrorHistoryOwner): void {
  const history = state.field(historyField, false)
  if (!history || (!undoDepth(state) && !redoDepth(state) && state.selection.ranges.length === 1)) {
    return
  }
  setWithLRU(codeMirrorHistoryCache, historyCacheKey(owner), {
    owner,
    doc: state.doc,
    selection: state.selection,
    history,
    workspaceHistoryMarkers: state.field(workspaceHistoryMarkerField, false)
  })
}

export function createCodeMirrorEditorState(
  owner: CodeMirrorHistoryOwner | null,
  config: EditorStateConfig & { doc: string }
): EditorState {
  const key = owner ? historyCacheKey(owner) : null
  const saved = key ? codeMirrorHistoryCache.get(key) : undefined
  const body = stripByteOrderMark(config.doc)
  const extensions = [initialFileFormat(config.doc), config.extensions ?? []]
  if (!key || !saved) {
    return EditorState.create({ ...config, doc: body, extensions })
  }
  codeMirrorHistoryCache.delete(key)
  const doc = Text.of(body.split(/\r\n?|\n/))
  // A background save or external edit may make old change offsets unsafe.
  if (!saved.doc.eq(doc)) {
    return EditorState.create({ ...config, doc, extensions })
  }
  return EditorState.create({
    ...config,
    doc,
    selection: saved.selection,
    extensions: [
      extensions,
      historyField.init(() => saved.history),
      saved.workspaceHistoryMarkers
        ? workspaceHistoryMarkerField.init(() => saved.workspaceHistoryMarkers!)
        : []
    ]
  })
}

/** Listen to CodeMirror scroll changes with a 150ms trailing debounce to persist resting scrollTop. */
export function installCodeMirrorScrollTracking(
  view: EditorView,
  viewStateKey: string
): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null
  const scroller = view.scrollDOM

  const onScroll = (): void => {
    if (timer !== null) {
      clearTimeout(timer)
    }
    timer = setTimeout(() => {
      setWithLRU(scrollTopCache, viewStateKey, scroller.scrollTop)
      timer = null
    }, 150)
  }

  scroller.addEventListener('scroll', onScroll, { passive: true })
  return () => {
    if (timer !== null) {
      clearTimeout(timer)
      timer = null
    }
    scroller.removeEventListener('scroll', onScroll)
  }
}

/** Save the current scroll position and primary selection when leaving or unmounting a file. */
export function snapshotCodeMirrorViewState(view: EditorView, viewStateKey: string): void {
  setWithLRU(scrollTopCache, viewStateKey, view.scrollDOM.scrollTop)
  const main = view.state.selection.main
  setWithLRU(codemirrorSelectionCache, viewStateKey, { anchor: main.anchor, head: main.head })
}

/** Restore persisted selection and scroll position (skipped for scroll when reveal/liveTail owns scroll). */
export function restoreCodeMirrorViewState(
  view: EditorView,
  viewStateKey: string,
  restoreScroll: boolean
): void {
  const savedSel = codemirrorSelectionCache.get(viewStateKey)
  if (savedSel && view.state.selection.ranges.length === 1) {
    const maxOffset = view.state.doc.length
    view.dispatch({
      selection: {
        anchor: Math.min(Math.max(0, savedSel.anchor), maxOffset),
        head: Math.min(Math.max(0, savedSel.head), maxOffset)
      }
    })
  }
  if (!restoreScroll) {
    return
  }
  const savedScrollTop = scrollTopCache.get(viewStateKey)
  if (savedScrollTop !== undefined) {
    requestAnimationFrame(() => {
      if (view.dom.isConnected) {
        view.scrollDOM.scrollTop = savedScrollTop
      }
    })
  }
}

/** Compute 0-based UTF-16 selection endpoints for a 1-based reveal line, column, and optional match length. */
export function computeRevealSelectionRange(
  doc: Text,
  line1Based: number,
  column1Based?: number,
  matchLength?: number,
  rangeEnd?: FileRangeEnd
): { anchor: number; head: number } {
  const clampedLine = Math.min(Math.max(1, line1Based), doc.lines)
  const lineInfo = doc.line(clampedLine)
  const colOffset = Math.max(0, (column1Based ?? 1) - 1)
  const from = Math.min(lineInfo.from + colOffset, lineInfo.to)
  if (rangeEnd && rangeEnd.line >= clampedLine && rangeEnd.line <= doc.lines) {
    const last = doc.line(rangeEnd.line)
    const head = rangeEnd.column ? Math.min(last.from + rangeEnd.column - 1, last.to) : last.to
    return { anchor: from, head: Math.max(from, head) }
  }
  const head =
    matchLength != null && matchLength > 0 ? Math.min(from + matchLength, lineInfo.to) : from
  return { anchor: from, head }
}
