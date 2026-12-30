import type { ExecutionHostId } from '../../../../shared/execution-host/execution-host'
import { dropInBotFolders, useBotFolderDrag, type FolderDrag } from './use-bot-folder-drag'
import { startTransition, useCallback, useMemo, useRef } from 'react'
import { settleAllOrThrowFirst } from '../../../../shared/concurrency/map-with-concurrency'
import type React from 'react'
import { toast } from 'sonner'
import { useFloatingProjectGroupHeaderDrag } from '@/components/sidebar/worktree-list/drag/use-floating-project-group-header-drag'
import {
  ROOT_PROJECT_GROUP_HEADER_BUCKET,
  type ProjectGroupHeaderDragItem
} from '@/components/sidebar/worktree-list/drag/project-group-header-drop'
import { updateBot } from '@/lib/bot-catalog'
import { readBotHostState } from '@/lib/bot-catalog-snapshot'
import { reorderBotGroups } from '@/lib/bot-group-list'
import {
  captureBotSortSwitchGuard,
  switchBotSortToManualAfterDrop,
  type BotSortSwitchGuard
} from './bot-manual-sort-switch'
import { botErrorMessage } from './bot-presentation'
import type { BotSidebarSelectionEntry } from './use-bot-sidebar-selection'

type Batch = {
  writes: Promise<unknown>[]
  ranks: Map<string, number>
  groupOrders: Map<ExecutionHostId, Map<string, number>>
}

async function previewBotOrder(
  pending: Batch,
  sortGuard: BotSortSwitchGuard,
  showOrder: (ids: readonly string[]) => void
): Promise<void> {
  try {
    if (sortGuard.shouldSwitch()) {
      showOrder([...pending.ranks].sort((a, b) => a[1] - b[1]).map(([key]) => key))
    }
    await settleAllOrThrowFirst(pending.writes)
    if (sortGuard.shouldSwitch()) {
      switchBotSortToManualAfterDrop()
    }
  } catch (error) {
    toast.error(botErrorMessage(error))
  } finally {
    sortGuard.release()
  }
}

export function useBotSidebarReorder(
  entries: readonly BotSidebarSelectionEntry[],
  listRef: React.RefObject<HTMLDivElement | null>,
  canReorder: boolean,
  manual: boolean,
  showOrder: (ids: readonly string[]) => void,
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
  const pendingWritesRef = useRef<Batch | null>(null)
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
      if (!pendingWritesRef.current) {
        const pending: Batch = {
          writes: [],
          ranks: new Map(entries.map((entry, i) => [entry.id, i])),
          groupOrders: new Map()
        }
        pendingWritesRef.current = pending
        const sortGuard = captureBotSortSwitchGuard()
        queueMicrotask(() => {
          pendingWritesRef.current = null
          for (const [hostId, orders] of pending.groupOrders) {
            pending.writes.push(reorderBotGroups(hostId, orders))
          }
          startTransition(() => previewBotOrder(pending, sortGuard, showOrder))
        })
      }
      const { writes, ranks, groupOrders } = pendingWritesRef.current
      ranks.set(id, sidebarOrder)
      if (owner.sidebarOrder === sidebarOrder) {
        return
      }
      if (entry.kind === 'group') {
        const orders = groupOrders.get(entry.group.hostId) ?? new Map<string, number>()
        groupOrders.set(entry.group.hostId, orders.set(entry.group.id, sidebarOrder))
        return
      }
      writes.push(updateBot(entry.bot, { sidebarOrder }))
    },
    [entries, showOrder]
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
