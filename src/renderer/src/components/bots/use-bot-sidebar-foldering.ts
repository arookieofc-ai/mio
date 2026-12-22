import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { toast } from 'sonner'
import { useTranslate } from '@/i18n/use-translate'
import { arrangeFolders, moveToFolder } from './bot-sidebar-folders'
import { revealElementInScrollContainer } from '@/components/sidebar/worktree-list/navigation/worktree-sidebar-reveal'
import { botSidebarVirtualScrollers } from './bot-sidebar-virtual-scroll'
import { saveFolders, useBotFolders } from './bot-folder-storage'
import type { FolderAction } from './BotFolderMenu'
import { useBotSidebarSelection, type BotSidebarSelectionEntry } from './use-bot-sidebar-selection'

/** Folder grouping, placement actions, drag state inputs and selection for one Bots sidebar list. */
export function useBotSidebarFoldering({
  entries,
  savedEntries,
  manualOrder,
  listRef,
  activeWorkspaceId,
  activeGroupId
}: {
  entries: readonly BotSidebarSelectionEntry[]
  savedEntries: readonly BotSidebarSelectionEntry[]
  manualOrder: boolean
  listRef: RefObject<HTMLDivElement | null>
  activeWorkspaceId: string | null
  activeGroupId: string | null | undefined
}) {
  const t = useTranslate()
  const layout = useBotFolders(true)
  const grouped = useMemo(
    () =>
      layout.folders.length > 0 || layout.loose.length > 0
        ? arrangeFolders(entries, layout, manualOrder)
        : null,
    [entries, layout, manualOrder]
  )
  const visibleEntries = grouped?.visible ?? entries
  const rowEntries = grouped?.rows ?? entries
  const rowIds = useMemo(() => rowEntries.map((entry) => entry.id), [rowEntries])
  const {
    selectionForEntry: selection,
    selectedEntries,
    clearSelection
  } = useBotSidebarSelection({
    entries: visibleEntries,
    listRef,
    activeWorkspaceId,
    activeGroupId
  })
  const [folderAction, setFolderActionState] = useState<FolderAction | null>(null)
  const revision = useRef(0)
  const setFolderAction = useCallback((action: FolderAction | null) => {
    revision.current += 1
    setFolderActionState(action)
  }, [])
  const clearKeysSelection = useCallback(
    (_keys: readonly string[]) => {
      const entry = entries[0]
      if (entry) {
        selection(entry).onClearSelection()
      }
    },
    [entries, selection]
  )
  const revealFrame = useRef<number | null>(null)
  const revealFolder = useCallback(
    (id: string | null) => {
      if (revealFrame.current !== null) {
        cancelAnimationFrame(revealFrame.current)
        revealFrame.current = null
      }
      if (!id) {
        return
      }
      revealFrame.current = requestAnimationFrame(() => {
        revealFrame.current = null
        const list = listRef.current
        if (!list) {
          return
        }
        const header = list.querySelector<HTMLElement>(`[data-bot-folder="${CSS.escape(id)}"]`)
        if (header) {
          revealElementInScrollContainer(list, header, 'instant')
        } else {
          botSidebarVirtualScrollers.get(list)?.(`folder:${id}`)
        }
      })
    },
    [listRef]
  )
  useEffect(
    () => () => {
      if (revealFrame.current !== null) {
        cancelAnimationFrame(revealFrame.current)
      }
    },
    []
  )
  const moveEntries = useCallback(
    (keys: readonly string[], folder: string | null) => {
      const ticket = ++revision.current
      void saveFolders((current) => {
        if (folder !== null && !current.folders.some((candidate) => candidate.id === folder)) {
          toast.error(t('bots.folders.missing', 'The destination folder no longer exists.'))
          return current
        }
        return moveToFolder(
          current,
          keys,
          { folder },
          savedEntries.map((entry) => entry.id)
        )
      }).then((saved) => {
        if (saved && ticket === revision.current) {
          clearKeysSelection(keys)
          revealFolder(folder)
        }
      })
    },
    [clearKeysSelection, revealFolder, savedEntries, t]
  )
  const menu = useMemo(
    () => ({
      layout,
      rootIds: grouped?.rootIds ?? [],
      manualOrder: manualOrder && layout.loose.length ? layout.loose : undefined,
      edit: setFolderAction,
      move: moveEntries
    }),
    [grouped, layout, manualOrder, moveEntries, setFolderAction]
  )
  const drag = useMemo(
    () =>
      grouped
        ? { layout, savedEntries, visibleEntries: grouped.visible, selectedEntries, clearSelection }
        : undefined,
    [grouped, layout, savedEntries, selectedEntries, clearSelection]
  )
  return {
    layout,
    grouped,
    rowEntries,
    rowIds,
    selection,
    folderAction,
    setFolderAction,
    clearKeysSelection,
    revealFolder,
    menu,
    drag
  }
}
