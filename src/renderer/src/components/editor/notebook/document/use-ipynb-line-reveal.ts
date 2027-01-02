import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react'
import { useAppStore } from '@/store/index'
import type { PendingEditorReveal } from '@/store/slices/editor/types/pending-editor-reveal'
import { matchesPendingEditorFocusRequest } from '../../commands/pending-editor-focus-request'
import { findIpynbCellAtLine } from './ipynb-json-scanner'
import type { ParsedIpynb } from './ipynb-parse'

type IpynbLineRevealPane = {
  fileId: string
  worktreeId: string
  viewStateId: string
  canAutoFocus: boolean
}

function resolveRevealAutoFocus(pane: IpynbLineRevealPane): boolean {
  const state = useAppStore.getState()
  const focusRequest = state.pendingEditorFocusRequest
  const matchedRequest =
    focusRequest && matchesPendingEditorFocusRequest(focusRequest, pane) ? focusRequest : null
  if (matchedRequest) {
    state.consumeEditorFocusRequest(matchedRequest.token)
  }
  if (!pane.canAutoFocus) {
    return false
  }
  if (!matchedRequest) {
    return true
  }
  if (matchedRequest.expiresAt <= Date.now()) {
    return false
  }
  const active = typeof document !== 'undefined' ? document.activeElement : null
  return (
    active === null || active === document.body || active === matchedRequest.focusedAtOpen?.deref()
  )
}

/** Shows the cell that holds the opened line; search and links count lines in the notebook's JSON. */
export function useIpynbLineReveal(
  rootRef: RefObject<HTMLDivElement | null>,
  notebook: ParsedIpynb | null,
  reveal: PendingEditorReveal | null,
  { fileId, worktreeId, viewStateId, canAutoFocus }: IpynbLineRevealPane
): void {
  const canAutoFocusRef = useRef(canAutoFocus)
  useLayoutEffect(() => {
    canAutoFocusRef.current = canAutoFocus
  }, [canAutoFocus])

  useEffect(() => {
    if (!notebook || !reveal || reveal.canApply?.() === false) {
      return
    }
    const shouldFocus = resolveRevealAutoFocus({
      fileId,
      worktreeId,
      viewStateId,
      canAutoFocus: canAutoFocusRef.current
    })
    const index = findIpynbCellAtLine(notebook, reveal.line, reveal.column, reveal.lfPosition)
    const cell =
      index >= 0 ? rootRef.current?.querySelector('[data-ipynb-cells]')?.children[index] : undefined
    const source = cell?.querySelector<HTMLElement>('[data-ipynb-source]')
    const target = source ?? cell
    target?.scrollIntoView({ block: 'center' })
    if (shouldFocus) {
      source?.focus({ preventScroll: true })
    }
    reveal.onApplied?.()
    if (useAppStore.getState().pendingEditorReveal === reveal) {
      useAppStore.getState().setPendingEditorReveal(null)
    }
  }, [rootRef, notebook, reveal, fileId, worktreeId, viewStateId])
}
