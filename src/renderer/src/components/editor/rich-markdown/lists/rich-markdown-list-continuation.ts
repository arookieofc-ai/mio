import type { Editor } from '@tiptap/core'
import type { Node as ProseMirrorNode, ResolvedPos } from '@tiptap/pm/model'
import { TextSelection } from '@tiptap/pm/state'

function getEmptyListItemDepth(editor: Editor): number {
  const { selection } = editor.state

  if (!(selection instanceof TextSelection) || !selection.empty) {
    return -1
  }

  const { $from } = selection
  const paragraph = $from.parent
  if (
    paragraph.type.name !== 'paragraph' ||
    paragraph.content.size > 0 ||
    $from.parentOffset !== 0
  ) {
    return -1
  }

  for (let depth = $from.depth - 1; depth > 0; depth -= 1) {
    if ($from.node(depth).type.name === 'listItem') {
      return depth
    }
  }
  return -1
}

function resolveEditableEmptyOrderedListItem(editor: Editor) {
  const listItemDepth = getEmptyListItemDepth(editor)
  if (listItemDepth < 0) {
    return null
  }

  const { state, view } = editor
  const { $from } = state.selection
  const listDepth = listItemDepth - 1
  const list = $from.node(listDepth)
  if (list.type.name !== 'orderedList') {
    return null
  }
  const listItem = $from.node(listItemDepth)
  return { state, view, $from, list, listItem, listDepth, listItemDepth }
}

function isTopLevelSingleChildItem(
  $from: ResolvedPos,
  listDepth: number,
  listItem: ProseMirrorNode
): boolean {
  return (
    listItem.childCount === 1 &&
    (listDepth === 0 || $from.node(listDepth - 1).type.name !== 'listItem')
  )
}

export function commitEmptyOrderedListMarkerAsText(editor: Editor): boolean {
  const context = resolveEditableEmptyOrderedListItem(editor)
  if (!context) {
    return false
  }

  const { state, view, $from, list, listItem, listDepth } = context
  if (list.childCount !== 1 || !isTopLevelSingleChildItem($from, listDepth, listItem)) {
    return false
  }

  const paragraphType = state.schema.nodes.paragraph
  if (!paragraphType) {
    return false
  }

  const start = typeof list.attrs.start === 'number' ? list.attrs.start : 1
  const markerParagraph = paragraphType.create(null, state.schema.text(`${start}.`))
  const nextParagraph = paragraphType.create()
  const from = $from.before(listDepth)
  const to = from + list.nodeSize
  const tr = state.tr.replaceWith(from, to, [markerParagraph, nextParagraph])
  // Preserve an empty typed numbered marker because it may be literal text rather than an abandoned list.
  tr.setSelection(TextSelection.create(tr.doc, from + markerParagraph.nodeSize + 1))
  view.dispatch(tr.scrollIntoView())
  return true
}

export function isSingleEmptyTopLevelOrderedList(editor: Editor): boolean {
  const listItemDepth = getEmptyListItemDepth(editor)
  if (listItemDepth < 0) {
    return false
  }

  const { $from } = editor.state.selection
  const listDepth = listItemDepth - 1
  const list = $from.node(listDepth)
  const listItem = $from.node(listItemDepth)
  return (
    list.type.name === 'orderedList' &&
    list.childCount === 1 &&
    isTopLevelSingleChildItem($from, listDepth, listItem)
  )
}

export function exitTrailingEmptyOrderedListItem(editor: Editor): boolean {
  const context = resolveEditableEmptyOrderedListItem(editor)
  if (!context) {
    return false
  }

  const { state, view, $from, list, listItem, listDepth } = context
  const childIndex = $from.index(listDepth)
  if (
    list.childCount <= 1 ||
    childIndex !== list.childCount - 1 ||
    !isTopLevelSingleChildItem($from, listDepth, listItem)
  ) {
    return false
  }

  const paragraphType = state.schema.nodes.paragraph
  if (!paragraphType) {
    return false
  }

  const remainingList = list.copy(list.content.cut(0, list.content.size - listItem.nodeSize))
  const continuationParagraph = paragraphType.create()
  const from = $from.before(listDepth)
  const to = $from.after(listDepth)
  const tr = state.tr.replaceWith(from, to, [remainingList, continuationParagraph])
  // Loaded empty numbered items should exit to body text instead of extending the list.
  tr.setSelection(TextSelection.create(tr.doc, from + remainingList.nodeSize + 1))
  view.dispatch(tr.scrollIntoView())
  return true
}

export function collapseEmptyListContinuationParagraph(editor: Editor): boolean {
  const context = resolveEditableEmptyOrderedListItem(editor)
  if (!context) {
    return false
  }

  const { state, view, $from, listItem, listItemDepth } = context
  const childIndex = $from.index(listItemDepth)
  if (childIndex <= 0) {
    return false
  }

  const previousChild = listItem.child(childIndex - 1)
  if (previousChild.type.name !== 'paragraph' || previousChild.content.size === 0) {
    return false
  }

  const from = $from.before($from.depth)
  const to = $from.after($from.depth)
  const previousParagraphEnd = from - 1
  const tr = state.tr.delete(from, to)
  // Backspace after leaving a nested list must return to the parent text without removing its numbered marker.
  tr.setSelection(TextSelection.create(tr.doc, previousParagraphEnd))
  view.dispatch(tr.scrollIntoView())
  return true
}

export function convertEmptyNestedOrderedItemToContinuation(editor: Editor): boolean {
  const context = resolveEditableEmptyOrderedListItem(editor)
  if (!context) {
    return false
  }

  const { state, view, $from, list, listItem, listDepth } = context
  if (listDepth === 0 || $from.node(listDepth - 1).type.name !== 'listItem') {
    return false
  }

  if (list.childCount !== 1 || listItem.childCount !== 1) {
    return false
  }

  const replacementParagraph = state.schema.nodes.paragraph?.create()
  if (!replacementParagraph) {
    return false
  }

  const from = $from.before(listDepth)
  const to = from + list.nodeSize
  const tr = state.tr.replaceWith(from, to, replacementParagraph)
  // Exit an empty nested ordered item to a parent continuation line.
  tr.setSelection(TextSelection.create(tr.doc, from + 1))
  view.dispatch(tr.scrollIntoView())
  return true
}
