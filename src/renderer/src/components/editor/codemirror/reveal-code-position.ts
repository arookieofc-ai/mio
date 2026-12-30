import { foldedRanges, unfoldEffect } from '@codemirror/language'
import type { StateEffect } from '@codemirror/state'
import { EditorView } from '@codemirror/view'

export function revealCodePosition(view: EditorView, position: number, end = position): void {
  const effects: StateEffect<unknown>[] = [EditorView.scrollIntoView(position, { y: 'center' })]
  foldedRanges(view.state).between(position, end, (from, to) => {
    effects.push(unfoldEffect.of({ from, to }))
  })
  view.dispatch({
    selection: { anchor: position, head: end },
    effects,
    userEvent: 'select.navigate'
  })
  view.focus()
}
