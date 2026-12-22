import { dropInBotFolders, useBotFolderDrag, type FolderDrag } from './use-bot-folder-drag'
import { useCallback, useMemo, useRef } from 'react'
import type React from 'react'
import { toast } from 'sonner'
import { useFloatingProjectGroupHeaderDrag } from '@/components/sidebar/worktree-list/drag/use-floating-project-group-header-drag'
import {
  ROOT_PROJECT_GROUP_HEADER_BUCKET,
  type ProjectGroupHeaderDragItem
} from '@/components/sidebar/worktree-list/drag/project-group-header-drop'
import { updateBot } from '@/lib/bot-catalog'
import { readBotHostState } from '@/lib/bot-catalog-snapshot'
import { callBotRpc } from '@/lib/bot-hosts'
import { captureBotSortSwitchGuard, switchBotSortToManualAfterDrop } from './bot-manual-sort-switch'
import { botErrorMessage } from './bot-presentation'
import type { BotSidebarSelectionEntry } from './use-bot-sidebar-selection'

export function useBotSidebarReorder(
  entries: readonly BotSidebarSelectionEntry[],
  listRef: React.RefObject<HTMLDivElement | null>,
  canReorder: boolean,
  manual: boolean,
  folderDrag?: FolderDrag,
  rowIds?: readonly string[]
) {
  const botIdsByBucket = useMemo(
    () => new Map([[ROOT_PROJECT_GROUP_HEADER_BUCKET, rowIds ?? entries.map(({ id }) => id)]]),
    [entries, rowIds]
  )
  const folders = folderDrag?.layout.folders
  const dragItemById = useMemo(() => {
    const items = new Map<string, ProjectGroupHeaderDragItem>(
      // Outside Manual, emit every entry on a real move so switching to Manual stays in sync even if old slots match.
      entries.map((entry) => [
        entry.id,
        {
          parentGroupId: null,
          tabOrder: manual
            ? ((entry.kind === 'bot' ? entry.bot : entry.group).sidebarOrder ?? -1)
            : -1
        }
      ])
    )
    for (const folder of folders ?? []) {
      items.set(`folder:${folder.id}`, { parentGroupId: null, tabOrder: -1 })
    }
    return items
  }, [entries, folders, manual])
  const draggedIdRef = useRef<string | null>(null)
  const draggedKeysRef = useRef<readonly string[]>([])
  const pendingWritesRef = useRef<Promise<unknown>[] | null>(null)
  const commitOrder = useCallback(
    (id: string, sidebarOrder: number) => {
      const draggedId = draggedIdRef.current
      if (draggedId) {
        const dragged = entries.find((candidate) => candidate.id === draggedId)
        if (!dragged) {
          return
        }
        const draggedOwner = dragged.kind === 'bot' ? dragged.bot : dragged.group
        // A disconnected server's rows keep their place; a first drop doesn't write to them.
        if (readBotHostState(draggedOwner.hostId) !== 'live') {
          return
        }
      }
      const entry = entries.find((candidate) => candidate.id === id)
      if (!entry) {
        return
      }
      const owner = entry.kind === 'bot' ? entry.bot : entry.group
      if (readBotHostState(owner.hostId) !== 'live') {
        return
      }
      let writes = pendingWritesRef.current
      if (!writes) {
        writes = []
        pendingWritesRef.current = writes
        const batchWrites = writes
        const sortGuard = captureBotSortSwitchGuard()
        queueMicrotask(() => {
          if (pendingWritesRef.current === batchWrites) {
            pendingWritesRef.current = null
          }
          Promise.all(batchWrites).then(
            () => {
              const canSwitch = sortGuard.shouldSwitch()
              sortGuard.release()
              if (canSwitch) {
                switchBotSortToManualAfterDrop()
              }
            },
            (error: unknown) => {
              sortGuard.release()
              toast.error(botErrorMessage(error))
            }
          )
        })
      }
      if (owner.sidebarOrder === sidebarOrder) {
        return
      }
      const saved =
        entry.kind === 'group'
          ? callBotRpc(entry.group, 'bots.groups.reorder', {
              groupId: entry.group.id,
              sidebarOrder
            })
          : updateBot(entry.bot, { sidebarOrder })
      writes.push(saved)
    },
    [entries]
  )
  const drag = useFloatingProjectGroupHeaderDrag({
    sidebarProjectGroupHeaderIdsByBucket: botIdsByBucket,
    projectGroupById: dragItemById,
    onCommitProjectGroupTabOrder: canReorder && !folderDrag ? commitOrder : () => {},
    getScrollContainer: () => listRef.current
  })
  const dropInFolders = useCallback(
    (event: PointerEvent) => {
      const id = drag.state.draggingGroupId
      if (folderDrag && id) {
        const keys = draggedKeysRef.current.length ? draggedKeysRef.current : [id]
        dropInBotFolders(event, id, listRef.current, folderDrag, keys, canReorder, manual)
      }
    },
    [drag.state.draggingGroupId, folderDrag, canReorder, manual, listRef]
  )
  useBotFolderDrag(
    listRef,
    folderDrag ? drag.state.draggingGroupId : null,
    canReorder,
    folderDrag ? dropInFolders : undefined
  )
  const onHandlePointerDown = useCallback(
    (event: React.PointerEvent<HTMLElement>, id: string) => {
      draggedIdRef.current = id
      const selected = folderDrag?.selectedEntries
      draggedKeysRef.current = selected?.some((entry) => entry.id === id)
        ? selected.map((entry) => entry.id)
        : [id]
      drag.onHandlePointerDown(event, id)
    },
    [drag, folderDrag]
  )
  return {
    ...drag,
    onHandlePointerDown,
    offsets: canReorder && !folderDrag ? drag.state.previewOffsetsById : undefined
  }
}
