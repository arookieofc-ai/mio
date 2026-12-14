import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useAppStore } from '@/store/index'
import { useRepoById } from '@/store/repos/use-repository-catalog'
import type { Worktree } from '../../../../../../shared/worktree/types'
import { useContextWorkspaceStatuses } from '../../workspace-status/presentation/use-workspace-board-statuses'
import {
  useMenuScopedField,
  useMenuScopedValue,
  useMenuScopedWorktreeCatalog
} from './use-menu-scoped-worktree-catalog'
import { useMenuLineageParent } from './use-menu-lineage-parent'
import {
  hasSleepableWorkspaceActivity,
  useWorkspaceLineageMenuActions
} from './workspace-lineage-menu-actions'
import { parseWorkspaceKey } from '../../../../../../shared/workspace/identity/workspace-scope'
import { getDeleteStateForWorktreeHost } from '../deletion/worktree-delete-state-host-match'
import {
  getSharedWorkspaceStatus,
  isContextWorktreeDeletable,
  shouldRemoveProjectFromContextMenu
} from './worktree-context-menu-policy'
import {
  type OpenedWorktreeDeleteTarget,
  useWorktreeContextMenuCommands
} from './use-worktree-context-menu-commands'
import { selectWorkspaceShowsUnread } from '../../workspace-card/slots/worktree-card-slot-rollup'
import {
  useWorktreeParentPickerTransition,
  type PendingParentPicker
} from '../parenting/use-worktree-parent-picker-transition'
import { useWorktreeContextMenuSecondaryActions } from './use-worktree-context-menu-secondary-actions'
import { useCloseAllContextMenus } from '@/lib/overlay-interaction/close-all-context-menus'
import { getWorktreeContextMenuBatchLabels } from './workspace-batch-action-labels'
import { useTranslate } from '@/i18n/use-translate'

export type WorktreeContextMenuProps = {
  worktree: Worktree
  children: React.ReactNode
  contentClassName?: string
  selectedWorktrees?: readonly Worktree[]
  onContextMenuSelect?: (event: React.MouseEvent<HTMLElement>) => readonly Worktree[]
  onAssignWorkspaceStatus?: (worktreeIds: readonly string[], status: string) => void
  onOpenChange?: (open: boolean) => void
  onLifecycleComplete?: () => void
}

export function useWorktreeContextMenuModel({
  worktree,
  children,
  contentClassName,
  selectedWorktrees,
  onContextMenuSelect,
  onAssignWorkspaceStatus,
  onOpenChange,
  onLifecycleComplete
}: WorktreeContextMenuProps) {
  const t = useTranslate()
  const defaultSelectedWorktrees = useMemo(() => [worktree], [worktree])
  const effectiveSelectedWorktrees = selectedWorktrees ?? defaultSelectedWorktrees
  const updateWorktreeMeta = useAppStore((s) => s.updateWorktreeMeta)
  const setWorkspaceUnreadByUser = useAppStore((s) => s.setWorkspaceUnreadByUser)
  const setWorktreesPinnedAndReveal = useAppStore((s) => s.setWorktreesPinnedAndReveal)
  const openModal = useAppStore((s) => s.openModal)
  const projectGroups = useAppStore((s) => s.projectGroups)
  const createProjectGroup = useAppStore((s) => s.createProjectGroup)
  const moveProjectToGroup = useAppStore((s) => s.moveProjectToGroup)
  const repo = useRepoById(worktree.repoId)
  const deleteState = useAppStore((s) =>
    getDeleteStateForWorktreeHost(worktree, s.deleteStateByWorktreeId)
  )
  // Delete stays tied to the checkout that opened the menu, including after a same-key replacement.
  const [openedDeleteTarget, setOpenedDeleteTarget] = useState<OpenedWorktreeDeleteTarget | null>(
    null
  )
  const menuOpen = openedDeleteTarget !== null
  // Capture Option/Alt at menu open so Developer visibility cannot move items under the pointer.
  const [developerMenuRevealed, setDeveloperMenuRevealed] = useState(false)
  const [menuPoint, setMenuPoint] = useState({ x: 0, y: 0 })
  const [contextWorktrees, setContextWorktrees] = useState<readonly Worktree[]>(
    effectiveSelectedWorktrees
  )
  const [createGroupDialogOpen, setCreateGroupDialogOpen] = useState(false)
  const createGroupDialogActiveRef = useRef(false)
  const [parentPicker, setParentPicker] = useState<PendingParentPicker | null>(null)
  const [parentPickerOpen, setParentPickerOpen] = useState(false)
  const pendingParentPickerRef = useRef<PendingParentPicker | null>(null)
  const parentPickerFallbackTimerRef = useRef<number | null>(null)
  const parentPickerUnmountTimerRef = useRef<number | null>(null)
  const lifecycleStartedRef = useRef(false)
  const isDeleting = deleteState?.isDeleting ?? false
  const { repoMap, worktreeMap, allWorktrees } = useMenuScopedWorktreeCatalog(menuOpen)
  const worktreeLineageById = useMenuScopedField(menuOpen, (state) => state.worktreeLineageById)
  const workspaceLineageByChildKey = useMenuScopedField(
    menuOpen,
    (state) => state.workspaceLineageByChildKey
  )
  const updateWorktreeLineage = useAppStore((s) => s.updateWorktreeLineage)
  const tabsByWorktree = useMenuScopedField(menuOpen, (state) => state.tabsByWorktree)
  const ptyIdsByTabId = useMenuScopedField(menuOpen, (state) => state.ptyIdsByTabId)
  const browserTabsByWorktree = useMenuScopedField(menuOpen, (state) => state.browserTabsByWorktree)
  const unifiedTabsByWorktree = useMenuScopedField(menuOpen, (state) => state.unifiedTabsByWorktree)
  // The menu offers what the card shows: unread when any agent result or the flag is unread.
  const showsUnread = useMenuScopedValue(
    menuOpen,
    (state) => selectWorkspaceShowsUnread(state, worktree),
    worktree.isUnread
  )
  const agentStatusByPaneKey = useMenuScopedField(menuOpen, (state) => state.agentStatusByPaneKey)
  const structuredChatSleptAtByPaneKey = useMenuScopedField(
    menuOpen,
    (state) => state.structuredChatSleptAtByPaneKey
  )
  const deleteStateByWorktreeId = useMenuScopedField(
    menuOpen,
    (state) => state.deleteStateByWorktreeId
  )
  const scopeRef = useRef<HTMLDivElement>(null)
  const contextMenuOpenedAtRef = useRef<number | null>(null)
  const activeContextWorktrees = menuOpen ? contextWorktrees : effectiveSelectedWorktrees
  const { workspaceStatuses, statusesForWorktree } =
    useContextWorkspaceStatuses(activeContextWorktrees)
  const isMultiContext = activeContextWorktrees.length > 1
  const workspaceScope = parseWorkspaceKey(worktree.id)
  const folderWorkspaceId =
    workspaceScope?.type === 'folder' ? workspaceScope.folderWorkspaceId : null
  const sleepActivity = useMemo(
    () => ({
      tabsByWorktree,
      ptyIdsByTabId,
      browserTabsByWorktree,
      unifiedTabsByWorktree,
      agentStatusByPaneKey,
      structuredChatSleptAtByPaneKey
    }),
    [
      agentStatusByPaneKey,
      browserTabsByWorktree,
      structuredChatSleptAtByPaneKey,
      ptyIdsByTabId,
      tabsByWorktree,
      unifiedTabsByWorktree
    ]
  )
  const sleepableWorktrees = useMemo(
    () =>
      activeContextWorktrees.filter((item) =>
        hasSleepableWorkspaceActivity(item.id, sleepActivity)
      ),
    [activeContextWorktrees, sleepActivity]
  )
  const lineageMenuActions = useWorkspaceLineageMenuActions({
    enabled: menuOpen && !isMultiContext,
    parent: worktree,
    worktrees: allWorktrees,
    lineageById: worktreeLineageById,
    activity: sleepActivity
  })
  const lineageDescendantCount = lineageMenuActions.descendants.length
  const subtreeSleepableWorktrees = lineageMenuActions.sleepableTargets
  const deletingContext = useMemo(
    () =>
      activeContextWorktrees.some(
        (item) => getDeleteStateForWorktreeHost(item, deleteStateByWorktreeId)?.isDeleting
      ),
    [activeContextWorktrees, deleteStateByWorktreeId]
  )
  const deletingSubtree = lineageMenuActions.targets.some(
    (item) => getDeleteStateForWorktreeHost(item, deleteStateByWorktreeId)?.isDeleting
  )
  const contextDeletePending = isMultiContext ? deletingContext : deletingSubtree
  const contextWorkspaceStatus = useMemo(
    () => getSharedWorkspaceStatus(activeContextWorktrees, statusesForWorktree),
    [activeContextWorktrees, statusesForWorktree]
  )
  const batchDeleteWorktrees = useMemo(
    () =>
      activeContextWorktrees.filter((item) => {
        const itemRepo = repoMap.get(item.repoId)
        return isContextWorktreeDeletable(item, itemRepo)
      }),
    [activeContextWorktrees, repoMap]
  )
  const removesProject = shouldRemoveProjectFromContextMenu(repo, worktree)
  const { sleepLabel, deleteLabel } = getWorktreeContextMenuBatchLabels(
    {
      isMultiContext,
      sleepableCount: sleepableWorktrees.length,
      deletableCount: batchDeleteWorktrees.length
    },
    t
  )
  const {
    hasParentLink,
    hasAnyContextLineage,
    cyclicLineageIds,
    validParent,
    eligibleParentCount
  } = useMenuLineageParent({
    menuOpen,
    worktree,
    activeContextWorktrees,
    allWorktrees,
    worktreeMap,
    repoMap,
    worktreeLineageById,
    workspaceLineageByChildKey
  })
  const validParentWorktreeId = validParent?.id ?? null

  const setMenuOpenState = useCallback(
    (open: boolean) => {
      setOpenedDeleteTarget(
        open
          ? {
              worktree: {
                id: worktree.id,
                instanceId: worktree.instanceId,
                hostId: worktree.hostId
              },
              folderWorkspaceId
            }
          : null
      )
      if (!open) {
        // Why: the reveal is per-open, so a later plain right-click can't inherit it.
        setDeveloperMenuRevealed(false)
      }
      onOpenChange?.(open)
    },
    [folderWorkspaceId, onOpenChange, worktree.hostId, worktree.id, worktree.instanceId]
  )

  useEffect(() => {
    if (!onLifecycleComplete) {
      return
    }
    if (menuOpen) {
      lifecycleStartedRef.current = true
    }
    if (
      !lifecycleStartedRef.current ||
      menuOpen ||
      createGroupDialogOpen ||
      createGroupDialogActiveRef.current ||
      parentPicker !== null ||
      pendingParentPickerRef.current !== null
    ) {
      return
    }
    const timer = window.setTimeout(() => {
      if (createGroupDialogActiveRef.current || pendingParentPickerRef.current !== null) {
        return
      }
      lifecycleStartedRef.current = false
      onLifecycleComplete?.()
    }, 0)
    return () => window.clearTimeout(timer)
  }, [createGroupDialogOpen, menuOpen, onLifecycleComplete, parentPicker])

  useCloseAllContextMenus(setMenuOpenState)

  useEffect(
    () => () => {
      if (parentPickerFallbackTimerRef.current != null) {
        window.clearTimeout(parentPickerFallbackTimerRef.current)
      }
      if (parentPickerUnmountTimerRef.current != null) {
        window.clearTimeout(parentPickerUnmountTimerRef.current)
      }
    },
    []
  )

  const commands = useWorktreeContextMenuCommands({
    getState: useAppStore.getState,
    activeContextWorktrees,
    batchDeleteWorktrees,
    createGroupDialogActiveRef,
    createProjectGroup,
    folderWorkspaceId,
    isMultiContext,
    moveProjectToGroup,
    onAssignWorkspaceStatus,
    openedDeleteTarget,
    openModal,
    repo,
    scopeRef,
    setCreateGroupDialogOpen,
    setMenuOpenState,
    setWorkspaceUnreadByUser,
    setWorktreesPinnedAndReveal,
    showsUnread,
    sleepableWorktrees,
    subtreeSleepableWorktrees,
    statusesForWorktree,
    updateWorktreeMeta,
    validParent,
    worktree
  })
  const { handleOpenParentPicker, handleParentPickerOpenChange, openPendingParentPicker } =
    useWorktreeParentPickerTransition({
      fallbackTimerRef: parentPickerFallbackTimerRef,
      pendingRef: pendingParentPickerRef,
      scopeRef,
      setMenuOpenState,
      setParentPicker,
      setParentPickerOpen,
      unmountTimerRef: parentPickerUnmountTimerRef,
      worktree
    })
  const { handleRemoveParentLink, suppressOpeningPointerEvent } =
    useWorktreeContextMenuSecondaryActions({
      activeContextWorktrees,
      contextMenuOpenedAtRef,
      updateWorktreeLineage
    })

  const handleCloseAutoFocus = useCallback(
    (event: Event) => {
      // Suppress Radix focus restoration to a hidden trigger that can scroll the virtual list after Sleep/Delete.
      event.preventDefault()
      if (pendingParentPickerRef.current) {
        window.setTimeout(openPendingParentPicker, 0)
        return
      }
      const sidebar = scopeRef.current?.closest('[data-worktree-sidebar]')
      if (!(sidebar instanceof HTMLElement)) {
        return
      }
      const active = sidebar.ownerDocument.activeElement
      // Why: an outside click, or a dialog opened by an item, already owns focus (#46550).
      if (active && active !== sidebar.ownerDocument.body && !sidebar.contains(active)) {
        return
      }
      sidebar.focus({ preventScroll: true })
    },
    [openPendingParentPicker]
  )

  return {
    ...commands,
    showsUnread,
    activeContextWorktrees,
    batchDeleteWorktrees,
    browserTabsByWorktree,
    children,
    contentClassName,
    contextDeletePending,
    contextMenuOpenedAtRef,
    contextWorkspaceStatus,
    createGroupDialogOpen,
    cyclicLineageIds,
    deleteLabel,
    deletingContext,
    deletingSubtree,
    developerMenuRevealed,
    eligibleParentCount,
    effectiveSelectedWorktrees,
    folderWorkspaceId,
    handleCloseAutoFocus,
    handleOpenParentPicker,
    handleParentPickerOpenChange,
    handleRemoveParentLink,
    hasAnyContextLineage,
    hasParentLink,
    isDeleting,
    isMultiContext,
    lineageDescendantCount,
    menuOpen,
    menuPoint,
    onContextMenuSelect,
    parentPicker,
    parentPickerOpen,
    projectGroups,
    ptyIdsByTabId,
    removesProject,
    repo,
    scopeRef,
    setContextWorktrees,
    setDeveloperMenuRevealed,
    setMenuOpenState,
    setMenuPoint,
    sleepLabel,
    sleepableWorktrees,
    subtreeSleepableWorktrees,
    suppressOpeningPointerEvent,
    tabsByWorktree,
    validParentWorktreeId,
    worktree,
    workspaceStatuses
  }
}

export type WorktreeContextMenuModel = ReturnType<typeof useWorktreeContextMenuModel>
