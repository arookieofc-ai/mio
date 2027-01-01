import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { toggleSetValue } from '../../../../../shared/collections/toggle-set-value'
import {
  defaultRangeExtractor,
  measureElement as measureVirtualElementSize,
  observeElementRect,
  useVirtualizer,
  type Range
} from '@tanstack/react-virtual'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import { ActivityThreadListToolbar } from './activity-thread-list-toolbar'
import {
  getActiveStickyHeaderIndex,
  getActiveStickyHeaderIndexForScroll,
  getPreviousStickyHeaderIndex
} from '../../sidebar/worktree-list/viewport/virtual-rows'
import {
  ActivityThreadVirtualRow,
  type ActivityGroupHeaderRenderer
} from './activity-thread-virtual-row'
import { ActivityThreadListResizeHandle } from './activity-thread-list-resize-handle'
import {
  buildActivityVirtualItems,
  estimateActivityVirtualItemSize,
  findActivityThreadItemIndex,
  getActivityHeaderItemIndexes,
  getActivityVirtualItemKey
} from './activity-thread-virtual-items'
import { ActivityThreadCollapseContext } from './activity-thread-collapse-context'
import { useActivityThreadSelection } from './use-activity-thread-selection'
import { useActivityScrollMemory } from './use-activity-scroll-memory'
import { buildProjectSessionVirtualItems } from '../../sidebar/project-sessions/project-session-tree'
import type { AgentChildRowModel } from '../../../../../shared/agent-status/presentation/agent-child-row-model'
import type {
  ActivityGroupBy,
  ThreadReadFilter
} from '../../../../../shared/agent-status/presentation/agents-view-thread-filters'
import type { ActivityThreadGroup, AgentPaneThread } from '../threads/activity-thread-types'

const ZERO_RECT_FALLBACK_VIEWPORT = { width: 320, height: 600 }
const observeActivityListRect: typeof observeElementRect = (instance, cb) =>
  observeElementRect(instance, (rect) => {
    cb(rect.height > 0 ? rect : ZERO_RECT_FALLBACK_VIEWPORT)
  })

export function ActivityThreadListPane({
  threadListRef,
  threadListWidth,
  activityFilterInputRef,
  query,
  onQueryChange,
  groupBy,
  onGroupByChange,
  readFilter,
  onReadFilterChange,
  compactMode,
  showChildAgents,
  hasUnreadThreads,
  onCompactModeChange,
  onShowChildAgentsChange,
  onMarkAllThreadsRead,
  hasCompletedThreads,
  onClearCompleted,
  visibleThreadGroups,
  visibleThreadCount,
  selectedPaneKey,
  onSelectThread,
  onJumpToWorkspace,
  onMarkThreadRead,
  onMarkThreadUnread,
  onMarkThreadsRead,
  onMarkThreadsUnread,
  canJumpToWorkspace,
  allowMarkUnreadWhenSelected = false,
  showJumpAction = true,
  isThreadListResizing,
  onResizeStart,
  showFilterControls = true,
  showOptionsMenu = true,
  showInlineActions = true,
  collapsedGroupKeys,
  onToggleGroupCollapse,
  renderGroupHeader,
  parentPaneKeyByChild,
  onSelectSubagent,
  emptyMessage,
  scrollTopRef
}: {
  threadListRef?: React.RefObject<HTMLDivElement | null>
  threadListWidth?: number
  activityFilterInputRef: React.RefObject<HTMLInputElement | null>
  query: string
  onQueryChange: (query: string) => void
  groupBy: ActivityGroupBy
  onGroupByChange: (groupBy: ActivityGroupBy) => void
  readFilter: ThreadReadFilter
  onReadFilterChange: (readFilter: ThreadReadFilter) => void
  compactMode: boolean
  showChildAgents?: boolean
  hasUnreadThreads: boolean
  onCompactModeChange: (compactMode: boolean) => void
  onShowChildAgentsChange?: (showChildAgents: boolean) => void
  onMarkAllThreadsRead?: () => void
  hasCompletedThreads?: boolean
  onClearCompleted?: () => void
  visibleThreadGroups: ActivityThreadGroup[]
  visibleThreadCount: number
  selectedPaneKey: string | null
  onSelectThread: (thread: AgentPaneThread) => void
  onJumpToWorkspace: (thread: AgentPaneThread) => void
  onMarkThreadRead: (thread: AgentPaneThread) => void
  onMarkThreadUnread: (thread: AgentPaneThread) => void
  onMarkThreadsRead: (threads: readonly AgentPaneThread[]) => void
  onMarkThreadsUnread: (threads: readonly AgentPaneThread[]) => void
  canJumpToWorkspace: (thread: AgentPaneThread) => boolean
  allowMarkUnreadWhenSelected?: boolean
  showJumpAction?: boolean
  isThreadListResizing?: boolean
  onResizeStart?: React.MouseEventHandler<HTMLDivElement>
  showFilterControls?: boolean
  showOptionsMenu?: boolean
  showInlineActions?: boolean
  collapsedGroupKeys?: ReadonlySet<string>
  onToggleGroupCollapse?: (groupKey: string) => void
  renderGroupHeader?: ActivityGroupHeaderRenderer
  parentPaneKeyByChild?: ReadonlyMap<string, string>
  onSelectSubagent?: (parentThread: AgentPaneThread, model: AgentChildRowModel) => void
  emptyMessage?: string
  /** Optional view-local scroll memory; updated without triggering React renders. */
  scrollTopRef?: React.MutableRefObject<number>
}): React.JSX.Element {
  const t = useTranslate()
  const [internalCollapsedGroupKeys, setInternalCollapsedGroupKeys] = useState<Set<string>>(
    () => new Set()
  )
  // Prefer explicit collapse props, then retained caller context, then pane-local state.
  const contextCollapse = useContext(ActivityThreadCollapseContext)
  const isControlled = collapsedGroupKeys !== undefined && onToggleGroupCollapse !== undefined
  const effectiveCollapsedGroupKeys = isControlled
    ? collapsedGroupKeys
    : (contextCollapse?.collapsedGroupKeys ?? internalCollapsedGroupKeys)
  const handleToggleGroup = isControlled
    ? onToggleGroupCollapse
    : (contextCollapse?.onToggleGroupCollapse ??
      ((groupKey: string) => {
        setInternalCollapsedGroupKeys((prev) => {
          return toggleSetValue(prev, groupKey)
        })
      }))

  const scrollContainerRef = useRef<HTMLDivElement | null>(null)
  // Child lists start collapsed so spawning subagents cannot flood the sidebar.
  const [expandedSessionKeys, setExpandedSessionKeys] = useState<Set<string>>(() => new Set())
  const handleToggleSessionChildren = useCallback((key: string) => {
    setExpandedSessionKeys((prev) => toggleSetValue(prev, key))
  }, [])
  const autoExpandSessionChildren = query.trim().length > 0

  const virtualItems = useMemo(
    () =>
      renderGroupHeader && parentPaneKeyByChild
        ? buildProjectSessionVirtualItems({
            groups: visibleThreadGroups,
            collapsedGroupKeys: effectiveCollapsedGroupKeys,
            parentPaneKeyByChild,
            expandedSessionKeys,
            autoExpandAll: autoExpandSessionChildren
          })
        : buildActivityVirtualItems({
            groups: visibleThreadGroups,
            groupBy,
            collapsedGroupKeys: effectiveCollapsedGroupKeys
          }),
    [
      renderGroupHeader,
      parentPaneKeyByChild,
      visibleThreadGroups,
      effectiveCollapsedGroupKeys,
      expandedSessionKeys,
      autoExpandSessionChildren,
      groupBy
    ]
  )
  const headerItemIndexes = useMemo(
    () => getActivityHeaderItemIndexes(virtualItems),
    [virtualItems]
  )
  const { selectedKeys, handleSelectThread, getContextMenuTargets } = useActivityThreadSelection({
    virtualItems,
    scrollContainerRef,
    onSelectThread
  })
  const canMarkThreadUnread = useCallback(
    (thread: AgentPaneThread) =>
      !thread.isUnreportedSession &&
      !thread.isRetainedClosedSession &&
      (allowMarkUnreadWhenSelected || thread.paneKey !== selectedPaneKey),
    [allowMarkUnreadWhenSelected, selectedPaneKey]
  )
  const selectedItemIndex = useMemo(
    () => findActivityThreadItemIndex(virtualItems, selectedPaneKey),
    [virtualItems, selectedPaneKey]
  )

  // Key getItemKey to virtualItems: per-render closures invalidate measurements; a fully stable closure misses same-count reorders.
  const getItemKey = useCallback(
    (index: number) => {
      const item = virtualItems[index]
      return item ? getActivityVirtualItemKey(item) : `__stale_${index}`
    },
    [virtualItems]
  )
  const estimateSize = (index: number): number =>
    renderGroupHeader && virtualItems[index]?.type === 'thread'
      ? 30
      : estimateActivityVirtualItemSize(virtualItems[index], compactMode)
  const virtualizer = useVirtualizer({
    count: virtualItems.length,
    getScrollElement: () => scrollContainerRef.current,
    estimateSize,
    getItemKey,
    measureElement: (element, entry, instance) => {
      const measured = measureVirtualElementSize(element, entry, instance)
      if (measured > 0) {
        return measured
      }
      return estimateSize(Number.parseInt(element.getAttribute('data-index') ?? '', 10))
    },
    rangeExtractor: useCallback(
      (range: Range) => {
        const activeStickyIndex =
          groupBy !== 'none'
            ? getActiveStickyHeaderIndex(headerItemIndexes, range.startIndex)
            : null
        const previousStickyIndex =
          activeStickyIndex !== null
            ? getPreviousStickyHeaderIndex(headerItemIndexes, activeStickyIndex)
            : null
        const indexes = defaultRangeExtractor(range)
        if (
          activeStickyIndex === null &&
          previousStickyIndex === null &&
          (selectedItemIndex === null || selectedItemIndex < 0)
        ) {
          return indexes
        }
        const indexSet = new Set(indexes)
        if (activeStickyIndex !== null) {
          indexSet.add(activeStickyIndex)
        }
        if (previousStickyIndex !== null) {
          indexSet.add(previousStickyIndex)
        }
        if (selectedItemIndex !== null && selectedItemIndex >= 0) {
          indexSet.add(selectedItemIndex)
        }
        return Array.from(indexSet).sort((a, b) => a - b)
      },
      [groupBy, headerItemIndexes, selectedItemIndex]
    ),
    overscan: 8,
    observeElementRect: observeActivityListRect,
    useFlushSync: false
  })

  // Row heights differ between densities; drop stale measurements on toggle (not on mount).
  const measuredCompactModeRef = useRef(compactMode)
  useEffect(() => {
    if (measuredCompactModeRef.current === compactMode) {
      return
    }
    measuredCompactModeRef.current = compactMode
    virtualizer.measure()
  }, [virtualizer, compactMode])

  const totalSize = virtualizer.getTotalSize()
  const handleScroll = useActivityScrollMemory({
    scrollContainerRef,
    totalSize,
    scrollTopRef
  })

  const scrollOffset = virtualizer.scrollOffset ?? 0
  const activeStickyHeaderIndex =
    groupBy !== 'none'
      ? getActiveStickyHeaderIndexForScroll({
          rangeStartIndex: virtualizer.range?.startIndex ?? 0,
          scrollOffset,
          stickyHeaderIndexes: headerItemIndexes,
          virtualItems: virtualizer.getVirtualItems()
        })
      : null

  const resizable = onResizeStart !== undefined
  return (
    <aside
      ref={threadListRef}
      className={cn(
        'relative flex min-h-0 flex-col',
        resizable ? 'shrink-0 border-r border-border' : 'min-w-0 flex-1'
      )}
      style={resizable ? { width: threadListWidth } : undefined}
    >
      <ActivityThreadListToolbar
        activityFilterInputRef={activityFilterInputRef}
        query={query}
        onQueryChange={onQueryChange}
        groupBy={groupBy}
        onGroupByChange={onGroupByChange}
        readFilter={readFilter}
        onReadFilterChange={onReadFilterChange}
        compactMode={compactMode}
        showChildAgents={showChildAgents}
        hasUnreadThreads={hasUnreadThreads}
        onCompactModeChange={onCompactModeChange}
        onShowChildAgentsChange={onShowChildAgentsChange}
        onMarkAllThreadsRead={onMarkAllThreadsRead}
        hasCompletedThreads={hasCompletedThreads}
        onClearCompleted={onClearCompleted}
        resizable={resizable}
        showFilterControls={showFilterControls}
        showOptionsMenu={showOptionsMenu}
        showInlineActions={showInlineActions}
      />
      <div className="relative min-h-0 flex-1">
        <div
          ref={scrollContainerRef}
          onScroll={scrollTopRef ? handleScroll : undefined}
          className="h-full overflow-y-auto overflow-x-hidden px-1.5 pb-1.5 pt-px scrollbar-sleek"
        >
          <div
            className="relative w-full"
            style={{ height: virtualizer.getTotalSize() }}
            data-activity-virtual-list=""
          >
            {virtualizer.getVirtualItems().map((virtualRow) => {
              const item = virtualItems[virtualRow.index]
              if (!item) {
                return null
              }
              const isActiveSticky =
                item.type === 'header' && virtualRow.index === activeStickyHeaderIndex
              return (
                <div
                  key={virtualRow.key}
                  ref={virtualizer.measureElement}
                  data-index={virtualRow.index}
                  data-activity-sticky-header={item.type === 'header' ? '' : undefined}
                  data-activity-sticky-header-active={isActiveSticky ? '' : undefined}
                  className={cn(
                    'left-0 right-0 w-full',
                    isActiveSticky
                      ? cn(
                          'sticky -top-px z-20',
                          resizable ? 'bg-background' : 'bg-worktree-sidebar'
                        )
                      : 'absolute top-0'
                  )}
                  style={
                    isActiveSticky ? undefined : { transform: `translateY(${virtualRow.start}px)` }
                  }
                >
                  <ActivityThreadVirtualRow
                    item={item}
                    collapsed={
                      item.type === 'header' && effectiveCollapsedGroupKeys.has(item.group.key)
                    }
                    onToggleGroup={handleToggleGroup}
                    selectedPaneKey={selectedPaneKey}
                    multiSelectedKeys={selectedKeys}
                    onSelectThread={handleSelectThread}
                    onOpenThread={onSelectThread}
                    getContextMenuTargets={getContextMenuTargets}
                    onJumpToWorkspace={onJumpToWorkspace}
                    onMarkThreadRead={onMarkThreadRead}
                    onMarkThreadUnread={onMarkThreadUnread}
                    onMarkThreadsRead={onMarkThreadsRead}
                    onMarkThreadsUnread={onMarkThreadsUnread}
                    canJumpToWorkspace={canJumpToWorkspace}
                    canMarkThreadUnread={canMarkThreadUnread}
                    compactMode={compactMode}
                    showJumpAction={showJumpAction}
                    groupBy={groupBy}
                    renderGroupHeader={renderGroupHeader}
                    onToggleSessionChildren={handleToggleSessionChildren}
                    onSelectSubagent={onSelectSubagent}
                  />
                </div>
              )
            })}
          </div>
          {visibleThreadCount === 0 && virtualItems.length === 0 ? (
            <div className="px-3 py-8 text-center text-xs text-muted-foreground">
              {emptyMessage ??
                t(
                  'auto.components.activity.ActivityPrototypePage.7cd632006b',
                  'No agent activity matches these filters.'
                )}
            </div>
          ) : null}
        </div>
      </div>
      {resizable ? (
        <ActivityThreadListResizeHandle
          isResizing={isThreadListResizing}
          onResizeStart={onResizeStart}
        />
      ) : null}
    </aside>
  )
}
