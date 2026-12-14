import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { toggleSetValue } from '../../../../shared/collections/toggle-set-value'
import type React from 'react'
import {
  areSelectionsEqual,
  getSelectionIntent,
  pruneSelection,
  updateSelection
} from '@/lib/list-interaction/list-multi-selection'
import { useReusedArrayIdentity } from '@/components/sidebar/worktree-list/listing/use-reused-array-identity'

export type ListMultiSelection<T> = {
  visibleKeys: string[]
  selectedKeys: Set<string>
  selectedItems: T[]
  getItemForKey: (key: string) => T | undefined
  toggleSelection: (item: T) => void
  setAllSelected: (selected: boolean) => void
  /** Returns true for selection-only gestures (Cmd/Ctrl/Shift), which must not navigate. */
  updateSelectionForGesture: (
    event: Pick<React.MouseEvent, 'metaKey' | 'ctrlKey' | 'shiftKey'>,
    item: T
  ) => boolean
  /** Right-click inside a 2+ selection acts on all of it; elsewhere it resets to the item. */
  selectForContextMenu: (item: T) => readonly T[]
}

const EMPTY_SELECTED_ITEMS: never[] = []

// Keep getKey/getScope identities stable while selecting by render order.
export function useListMultiSelection<T>({
  items,
  getKey,
  getScope
}: {
  items: readonly T[]
  getKey: (item: T) => string
  /** Pointerdowns outside this element clear the selection. */
  getScope: () => Element | null
}): ListMultiSelection<T> {
  const indexByKey = useMemo(() => {
    const map = new Map<string, number>()
    for (let i = 0; i < items.length; i += 1) {
      const key = getKey(items[i])
      if (!map.has(key)) {
        map.set(key, i)
      }
    }
    return map
  }, [items, getKey])
  const itemAt = useCallback((index: number) => items[index], [items])
  return useIndexedListMultiSelection({ indexByKey, itemAt, getKey, getScope })
}

export function useIndexedListMultiSelection<T>({
  indexByKey,
  orderedKeys,
  itemAt,
  getKey,
  getScope
}: {
  indexByKey: ReadonlyMap<string, number>
  orderedKeys?: string[]
  itemAt: (index: number) => T
  getKey: (item: T) => string
  getScope: () => Element | null
}): ListMultiSelection<T> {
  const visibleKeys = useReusedArrayIdentity(
    useMemo(() => orderedKeys ?? [...indexByKey.keys()], [indexByKey, orderedKeys])
  )
  const getItemForKey = useCallback(
    (key: string) => {
      const index = indexByKey.get(key)
      return index === undefined ? undefined : itemAt(index)
    },
    [indexByKey, itemAt]
  )
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(() => new Set())
  const [selectionAnchorKey, setSelectionAnchorKey] = useState<string | null>(null)

  // Why: filters/grouping can hide selected rows; prune during render so nothing sees stale ids for unrendered items.
  if (selectedKeys.size > 0 || selectionAnchorKey !== null) {
    const prunedSelection = pruneSelection(selectedKeys, selectionAnchorKey, indexByKey)
    if (!areSelectionsEqual(selectedKeys, prunedSelection.selectedIds)) {
      setSelectedKeys(prunedSelection.selectedIds)
    }
    if (selectionAnchorKey !== prunedSelection.anchorId) {
      setSelectionAnchorKey(prunedSelection.anchorId)
    }
  }

  const selectedIndexes = useMemo(() => {
    if (selectedKeys.size === 0) {
      return []
    }
    if (selectedKeys.size === 1) {
      const onlyKey = selectedKeys.values().next().value
      const index = onlyKey !== undefined ? indexByKey.get(onlyKey) : undefined
      return index === undefined ? [] : [index]
    }
    const selected: number[] = []
    for (const [key, index] of indexByKey) {
      if (selectedKeys.has(key)) {
        selected.push(index)
      }
    }
    return selected
  }, [indexByKey, selectedKeys])
  const selectedItems = useReusedArrayIdentity(
    useMemo(() => {
      if (selectedIndexes.length === 0) {
        return EMPTY_SELECTED_ITEMS
      }
      const selected = selectedIndexes.map((index) => itemAt(index))
      return selectedKeys.size === 1 && selected[0] === undefined ? EMPTY_SELECTED_ITEMS : selected
    }, [itemAt, selectedIndexes, selectedKeys.size])
  )

  useEffect(() => {
    if (selectedKeys.size === 0) {
      return
    }

    const clearSelectionOutsideScope = (event: PointerEvent): void => {
      const target = event.target
      if (target instanceof Node && getScope()?.contains(target)) {
        return
      }
      setSelectedKeys(new Set())
      setSelectionAnchorKey(null)
    }

    document.addEventListener('pointerdown', clearSelectionOutsideScope, { capture: true })
    return () => {
      document.removeEventListener('pointerdown', clearSelectionOutsideScope, { capture: true })
    }
  }, [selectedKeys.size, getScope])

  // Why read through a ref: every plain click replaces the selection, and selection-keyed callbacks would re-render every memoized row.
  const latestSelectionRef = useRef<{
    visibleKeys: string[]
    selectedKeys: Set<string>
    selectionAnchorKey: string | null
    selectedItems: T[]
  } | null>(null)
  useLayoutEffect(() => {
    const current = latestSelectionRef.current
    if (current) {
      current.visibleKeys = visibleKeys
      current.selectedKeys = selectedKeys
      current.selectionAnchorKey = selectionAnchorKey
      current.selectedItems = selectedItems
    } else {
      latestSelectionRef.current = {
        visibleKeys,
        selectedKeys,
        selectionAnchorKey,
        selectedItems
      }
    }
  })

  const updateSelectionForGesture = useCallback(
    (event: Pick<React.MouseEvent, 'metaKey' | 'ctrlKey' | 'shiftKey'>, item: T): boolean => {
      const latest = latestSelectionRef.current
      if (!latest) {
        return false
      }
      const intent = getSelectionIntent(event, navigator.userAgent.includes('Mac'))
      const result = updateSelection({
        visibleIds: latest.visibleKeys,
        previousSelectedIds: latest.selectedKeys,
        previousAnchorId: latest.selectionAnchorKey,
        targetId: getKey(item),
        intent
      })
      setSelectedKeys(result.selectedIds)
      setSelectionAnchorKey(result.anchorId)
      // Plain click navigates; modifier gestures are selection-only so a batch can build without switching away.
      return intent !== 'replace'
    },
    [getKey]
  )

  const selectForContextMenu = useCallback(
    (item: T): readonly T[] => {
      const latest = latestSelectionRef.current
      const key = getKey(item)
      if (latest && latest.selectedKeys.has(key) && latest.selectedKeys.size > 1) {
        return latest.selectedItems
      }
      setSelectedKeys(new Set([key]))
      setSelectionAnchorKey(key)
      return [item]
    },
    [getKey]
  )

  const toggleSelection = useCallback(
    (item: T): void => {
      const key = getKey(item)
      setSelectedKeys((previous) => {
        return toggleSetValue(previous, key)
      })
      setSelectionAnchorKey(key)
    },
    [getKey]
  )

  const setAllSelected = useCallback(
    (selected: boolean): void => {
      setSelectedKeys(new Set(selected ? visibleKeys : []))
      setSelectionAnchorKey(null)
    },
    [visibleKeys]
  )

  return {
    visibleKeys,
    selectedKeys,
    selectedItems,
    getItemForKey,
    toggleSelection,
    setAllSelected,
    updateSelectionForGesture,
    selectForContextMenu
  }
}
