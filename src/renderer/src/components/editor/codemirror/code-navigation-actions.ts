import { captureEditorNavigation } from './openidea-navigation'
import { selectAll } from '@codemirror/commands'
import type { Text } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import type { EditorHierarchyMode } from '@/store/code-intelligence/code-intelligence-types'
import { useCodeIntelligenceStore } from '@/store/code-intelligence/use-code-intelligence-store'

import {
  dispatchCodeAction,
  type CodeActionKind,
  type CodeNavigationContext
} from './code-navigation-dispatch'
import { posToLineCol } from './openidea-text-position'

export type { CodeNavigationContext } from './code-navigation-dispatch'
export { posToLineCol, wordAtPosition } from './openidea-text-position'

const isMac = typeof navigator !== 'undefined' && navigator.platform.toLowerCase().includes('mac')

export function isPrimaryNavModifier(
  e: Pick<MouseEvent, 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>
): boolean {
  if (e.altKey || e.shiftKey) {
    return false
  }
  return isMac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey
}

export function stringLiteralAtPosition(
  doc: Text,
  pos: number
): { from: number; to: number; text: string } | null {
  const line = doc.lineAt(pos)
  const text = line.text
  if (!/\b(?:import|from|require|export)\b|#include/.test(text)) {
    return null
  }
  const rel = pos - line.from
  let active: { quote: string; start: number } | null = null
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]
    if (active) {
      if (ch === active.quote) {
        if (rel >= active.start && rel <= i) {
          return {
            from: line.from + active.start + 1,
            to: line.from + i,
            text: text.slice(active.start + 1, i)
          }
        }
        active = null
      }
    } else if (ch === "'" || ch === '"' || ch === '`') {
      active = { quote: ch, start: i }
    }
  }
  return null
}

export function triggerCodeAction(
  view: EditorView,
  ctx: CodeNavigationContext,
  action: CodeActionKind,
  pos?: number,
  coords?: { x: number; y: number }
): void {
  dispatchCodeAction(view, ctx, action, captureEditorNavigation(view), pos, coords)
}

export function runEditorNavigationAction(
  view: EditorView | null,
  ctx: CodeNavigationContext,
  action: 'definition' | 'references'
): void {
  if (view) {
    triggerCodeAction(view, ctx, action)
  }
}

export function openEditorOutline(view: EditorView | null, ctx: CodeNavigationContext): void {
  if (view) {
    triggerCodeAction(view, ctx, 'outline')
  }
}

export function openEditorFileHistory(view: EditorView | null): void {
  const request = view ? captureEditorNavigation(view)?.fileHistory?.() : undefined
  if (request) {
    useCodeIntelligenceStore.setState({ fileHistoryRequest: request })
  }
}

export function openEditorRecentLocations(view: EditorView | null): void {
  if (view) {
    captureEditorNavigation(view)?.recentLocations?.show()
  }
}

export type EditorNavigationActions = {
  onOpenOutline: () => void
  onGoToDefinition: () => void
  onFindReferences: () => void
  onOpenFileHistory: () => void
  onOpenRecentLocations: () => void
}

export function createEditorNavigationActions(
  viewRef: { readonly current: EditorView | null },
  ctx: CodeNavigationContext
): EditorNavigationActions {
  return {
    onOpenOutline: () => openEditorOutline(viewRef.current, ctx),
    onGoToDefinition: () => runEditorNavigationAction(viewRef.current, ctx, 'definition'),
    onFindReferences: () => runEditorNavigationAction(viewRef.current, ctx, 'references'),
    onOpenFileHistory: () => openEditorFileHistory(viewRef.current),
    onOpenRecentLocations: () => openEditorRecentLocations(viewRef.current)
  }
}

export function runCodeEditorClipboardCommand(
  view: EditorView | null,
  readOnly: boolean,
  command: 'cut' | 'copy' | 'paste' | 'select-all'
): void {
  if (!view) {
    return
  }
  const sel = view.state.selection.main
  if (command === 'select-all') {
    selectAll(view)
    view.focus()
    return
  }
  if (command === 'copy' || command === 'cut') {
    const selected = view.state.sliceDoc(sel.from, sel.to)
    if (selected) {
      void navigator.clipboard.writeText(selected).catch(() => {})
    }
    if (command === 'cut' && !readOnly && sel.from < sel.to) {
      view.dispatch({ changes: { from: sel.from, to: sel.to, insert: '' } })
    }
    view.focus()
    return
  }
  if (command === 'paste' && !readOnly) {
    void navigator.clipboard
      .readText()
      .then((clip) => {
        if (view.dom.isConnected && clip) {
          view.dispatch({ changes: { from: sel.from, to: sel.to, insert: clip } })
        }
        view.focus()
      })
      .catch(() => {})
  }
}

export function showHierarchyAtCursor(view: EditorView, mode: EditorHierarchyMode) {
  const { line, column } = posToLineCol(view.state.doc, view.state.selection.main.head)
  const request = captureEditorNavigation(view)?.hierarchy?.(mode, line, column)
  if (!request) {
    return false
  }
  useCodeIntelligenceStore.setState({ hierarchyRequest: request })
  return true
}
