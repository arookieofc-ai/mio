import { useCallback, useEffect, useRef } from 'react'
import type { Virtualizer } from '@tanstack/react-virtual'
import { useAppStore } from '@/store/index'
import type { FileExplorerRowProjection } from '../tree/file-explorer-row-projection'
import { useExplorerEditorFilePath } from './use-explorer-editor-file-path'

type UseFileExplorerAutoRevealParams = {
  activeWorktreeId: string | null
  worktreePath: string | null
  displayRootPath?: string | null
  pendingExplorerReveal: ReturnType<typeof useAppStore.getState>['pendingExplorerReveal']
  hasNameFilterQuery: boolean
  rowProjection: FileExplorerRowProjection
  selectedPath: string | null
  setSelectedPath: (path: string | null) => void
  virtualizer: Virtualizer<HTMLDivElement, Element>
}

/** Follow active editor files without flashing; expand collapsed ancestors through the reveal machinery. */
export function useFileExplorerAutoReveal({
  activeWorktreeId,
  worktreePath,
  displayRootPath = worktreePath,
  pendingExplorerReveal,
  hasNameFilterQuery,
  rowProjection,
  selectedPath,
  setSelectedPath,
  virtualizer
}: UseFileExplorerAutoRevealParams): void {
  const activeFilePath = useExplorerEditorFilePath(activeWorktreeId, displayRootPath)
  const followActiveFile = useAppStore((s) => s.settings?.fileExplorerFollowActiveFile ?? true)
  const prevActiveFilePathRef = useRef<string | null>(null)
  const realTreeRevealedFilePathRef = useRef<string | null>(null)
  const handledSelectionRef = useRef<string | null>(null)
  const scrollFrameRef = useRef<number | null>(null)

  const cancelScrollFrame = useCallback((): void => {
    if (scrollFrameRef.current === null) {
      return
    }
    cancelAnimationFrame(scrollFrameRef.current)
    scrollFrameRef.current = null
  }, [])

  useEffect(() => cancelScrollFrame, [cancelScrollFrame])

  useEffect(() => {
    if (!followActiveFile) {
      cancelScrollFrame()
      prevActiveFilePathRef.current = null
      realTreeRevealedFilePathRef.current = null
      if (
        pendingExplorerReveal?.flash === false &&
        pendingExplorerReveal === useAppStore.getState().pendingExplorerReveal
      ) {
        useAppStore.getState().clearPendingExplorerReveal()
      }
      return
    }
    const realTreeVisible = Boolean(worktreePath) && !hasNameFilterQuery
    // Why: a file handled among name-filter rows is revealed in the real tree once the filter clears.
    // A hidden tree leaves it unhandled, unless a kept name filter would be cleared by that reveal.
    const sameActiveFile = activeFilePath === prevActiveFilePathRef.current
    if (sameActiveFile) {
      if (!realTreeVisible || realTreeRevealedFilePathRef.current === activeFilePath) {
        return
      }
    } else if (!worktreePath && !hasNameFilterQuery) {
      prevActiveFilePathRef.current = null
      return
    } else {
      handledSelectionRef.current = selectedPath
    }
    prevActiveFilePathRef.current = activeFilePath
    realTreeRevealedFilePathRef.current = realTreeVisible ? activeFilePath : null

    if (!activeFilePath || !activeWorktreeId || !worktreePath) {
      return
    }

    // Don't override a pending manual reveal (e.g. from Source Control "Reveal in Explorer")
    if (pendingExplorerReveal) {
      return
    }

    const filePath = activeFilePath
    // Why: after the name filter clears, keep a row the user selected since the file was handled.
    if (
      sameActiveFile &&
      selectedPath !== filePath &&
      selectedPath !== handledSelectionRef.current
    ) {
      return
    }

    if (rowProjection.hasPath(filePath)) {
      setSelectedPath(filePath)
      handledSelectionRef.current = filePath
      const targetIndex = rowProjection.getIndexByPath(filePath)
      if (targetIndex !== null) {
        cancelScrollFrame()
        scrollFrameRef.current = requestAnimationFrame(() => {
          scrollFrameRef.current = null
          virtualizer.scrollToIndex(targetIndex, { align: 'auto' })
        })
      }
    } else {
      // Queuing the reveal expands the real tree and clears a name filter, so it is handled.
      realTreeRevealedFilePathRef.current = activeFilePath
      useAppStore.setState({
        pendingExplorerReveal: {
          worktreeId: activeWorktreeId,
          filePath,
          requestId: Date.now(),
          flash: false
        }
      })
    }
  }, [
    activeFilePath,
    activeWorktreeId,
    cancelScrollFrame,
    worktreePath,
    followActiveFile,
    pendingExplorerReveal,
    hasNameFilterQuery,
    rowProjection,
    selectedPath,
    setSelectedPath,
    virtualizer
  ])
}
