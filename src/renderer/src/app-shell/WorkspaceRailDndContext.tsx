import React, {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useSyncExternalStore
} from 'react'
import {
  DndContext,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type Modifier
} from '@dnd-kit/core'
import type {
  ActivityBarSide,
  ActiveRightSidebarTab
} from '../../../shared/ui-chrome/ui-chrome-types'
import type { CheckStatus } from '../../../shared/github/pull-requests/pull-request-types'
import { useAppStore } from '@/store'
import { useTranslate } from '@/i18n/use-translate'
import { parseAppRailDragId } from '@/components/app-rail/app-rail-order'
import type { ActivityBarItem } from '@/components/right-sidebar/activity-bar/activity-bar-buttons'
import { activityBarDragAnnouncements } from '@/components/right-sidebar/activity-bar/activity-bar-drag-announcements'
import { createWorkspaceRailCollisionDetection } from './workspace-rail-collision'

export type HostedAppRailTools = {
  side: ActivityBarSide
  items: ActivityBarItem[]
  allItems: ActivityBarItem[]
  effectiveTab: ActiveRightSidebarTab | null
  hiddenActiveItem?: ActivityBarItem
  isBotPage: boolean
  isBotSurface: boolean
  checksStatus: CheckStatus | 'cancelled' | null
  onSelect: (tab: ActiveRightSidebarTab, fromKeyboard: boolean) => void
  onUseTop: () => void
  onMoveItem: (tab: ActiveRightSidebarTab, side: ActivityBarSide) => void
}

type RailDndHandler = {
  orderedItems: readonly ActivityBarItem[]
  onDragEnd: (event: DragEndEvent) => void
}

type AppRailDndHandler = {
  getLabel: (id: string | number) => string
  onDragEnd: (event: DragEndEvent) => boolean
}

type WorkspaceRailDndRegistry = {
  registerRightSidebar: (handler: RailDndHandler) => () => void
  registerAppRail: (handler: AppRailDndHandler) => () => void
  setHostedTools: (side: ActivityBarSide, tools: HostedAppRailTools | null) => void
  getHostedTools: (side: ActivityBarSide) => HostedAppRailTools | null
  subscribeHostedTools: (listener: () => void) => () => void
}

const WorkspaceRailDndContext = createContext<WorkspaceRailDndRegistry | null>(null)

const EMPTY_HANDLER: RailDndHandler = {
  orderedItems: [],
  onDragEnd: () => undefined
}

const EMPTY_APP_RAIL_HANDLER: AppRailDndHandler = {
  getLabel: () => '',
  onDragEnd: () => false
}

function sameActivityItems(a: readonly ActivityBarItem[], b: readonly ActivityBarItem[]): boolean {
  if (a === b) {
    return true
  }
  if (a.length !== b.length) {
    return false
  }
  for (let index = 0; index < a.length; index += 1) {
    if (a[index] !== b[index]) {
      return false
    }
  }
  return true
}

function sameHostedToolsData(a: HostedAppRailTools | null, b: HostedAppRailTools | null): boolean {
  if (a === b) {
    return true
  }
  if (!a || !b) {
    return false
  }
  return (
    a.side === b.side &&
    a.effectiveTab === b.effectiveTab &&
    a.hiddenActiveItem === b.hiddenActiveItem &&
    a.isBotPage === b.isBotPage &&
    a.isBotSurface === b.isBotSurface &&
    a.checksStatus === b.checksStatus &&
    sameActivityItems(a.items, b.items) &&
    sameActivityItems(a.allItems, b.allItems)
  )
}

/** Shared DndContext spanning RightSidebar's docks and AppRail so items drag across both edges. */
export function WorkspaceRailDndProvider({
  children
}: {
  children: React.ReactNode
}): React.JSX.Element {
  const t = useTranslate()
  const vertical = useAppStore((s) => s.activityBarPosition === 'side')
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }))
  const rightSidebarRef = useRef<RailDndHandler>(EMPTY_HANDLER)
  const appRailRef = useRef<AppRailDndHandler>(EMPTY_APP_RAIL_HANDLER)
  const hostedToolsRef = useRef<Record<ActivityBarSide, HostedAppRailTools | null>>({
    left: null,
    right: null
  })
  const hostedToolsListenersRef = useRef(new Set<() => void>())
  const contextValue = useMemo<WorkspaceRailDndRegistry>(
    () => ({
      registerRightSidebar: (handler) => {
        rightSidebarRef.current = handler
        return () => {
          if (rightSidebarRef.current === handler) {
            rightSidebarRef.current = EMPTY_HANDLER
          }
        }
      },
      registerAppRail: (handler) => {
        appRailRef.current = handler
        return () => {
          if (appRailRef.current === handler) {
            appRailRef.current = EMPTY_APP_RAIL_HANDLER
          }
        }
      },
      setHostedTools: (side, tools) => {
        const prev = hostedToolsRef.current[side]
        if (sameHostedToolsData(prev, tools)) {
          // Keep latest callbacks without triggering subscribers when data props did not change.
          if (prev && tools) {
            hostedToolsRef.current[side] = tools
          }
          return
        }
        hostedToolsRef.current[side] = tools
        for (const listener of hostedToolsListenersRef.current) {
          listener()
        }
      },
      getHostedTools: (side) => hostedToolsRef.current[side],
      subscribeHostedTools: (listener) => {
        hostedToolsListenersRef.current.add(listener)
        return () => {
          hostedToolsListenersRef.current.delete(listener)
        }
      }
    }),
    []
  )
  const collisionDetection = useMemo(
    () => createWorkspaceRailCollisionDetection(vertical),
    [vertical]
  )
  const modifiers = useMemo<Modifier[]>(
    () => [
      ({ active, transform }) => {
        if (active && parseAppRailDragId(active.id) !== null) {
          return transform
        }
        if (!vertical) {
          return { ...transform, y: 0 }
        }
        return transform
      }
    ],
    [vertical]
  )
  const announcements = useMemo(() => {
    const labelFor = (id: string | number): string => appRailRef.current.getLabel(id)
    const fallback = () => activityBarDragAnnouncements(rightSidebarRef.current.orderedItems, t)
    return {
      onDragStart: (
        args: Parameters<ReturnType<typeof activityBarDragAnnouncements>['onDragStart']>[0]
      ) => {
        const label = labelFor(args.active.id)
        return label
          ? t('activityBar.dragStart', 'Picked up {{name}}', { name: label })
          : fallback().onDragStart(args)
      },
      onDragOver: (
        args: Parameters<ReturnType<typeof activityBarDragAnnouncements>['onDragOver']>[0]
      ) => {
        const label = labelFor(args.active.id)
        if (!label) {
          return fallback().onDragOver(args)
        }
        if (!args.over) {
          return undefined
        }
        const target = labelFor(args.over.id)
        return target
          ? t('activityBar.dragOver', '{{name}} over {{target}}', { name: label, target })
          : fallback().onDragOver(args)
      },
      onDragEnd: (
        args: Parameters<ReturnType<typeof activityBarDragAnnouncements>['onDragEnd']>[0]
      ) => {
        const label = labelFor(args.active.id)
        return label
          ? t('activityBar.dragEnd', 'Dropped {{name}}', { name: label })
          : fallback().onDragEnd(args)
      },
      onDragCancel: (
        args: Parameters<ReturnType<typeof activityBarDragAnnouncements>['onDragCancel']>[0]
      ) => {
        const label = labelFor(args.active.id)
        return label
          ? t('activityBar.dragCancel', 'Cancelled moving {{name}}', { name: label })
          : fallback().onDragCancel(args)
      }
    }
  }, [t])

  return (
    <WorkspaceRailDndContext.Provider value={contextValue}>
      <DndContext
        sensors={sensors}
        collisionDetection={collisionDetection}
        modifiers={modifiers}
        accessibility={{ announcements }}
        onDragEnd={(event) => {
          if (appRailRef.current.onDragEnd(event)) {
            return
          }
          rightSidebarRef.current.onDragEnd(event)
        }}
      >
        {children}
      </DndContext>
    </WorkspaceRailDndContext.Provider>
  )
}

export function useRegisterAppRailHostedTools(tools: HostedAppRailTools | null): void {
  const registry = useContext(WorkspaceRailDndContext)
  const side = tools?.side
  useLayoutEffect(() => {
    if (!registry || !tools) {
      return
    }
    registry.setHostedTools(tools.side, tools)
  })
  useLayoutEffect(() => {
    if (!registry || !side) {
      return
    }
    return () => registry.setHostedTools(side, null)
  }, [registry, side])
}

export function useAppRailHostedTools(side: ActivityBarSide): HostedAppRailTools | null {
  const registry = useContext(WorkspaceRailDndContext)
  const subscribe = useCallback(
    (listener: () => void) =>
      registry ? registry.subscribeHostedTools(listener) : () => undefined,
    [registry]
  )
  const getSnapshot = useCallback(
    () => (registry ? registry.getHostedTools(side) : null),
    [registry, side]
  )
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}

export function RightSidebarRailDndHost({
  orderedItems,
  onDragEnd,
  children
}: RailDndHandler & { children: React.ReactNode }): React.JSX.Element {
  const registry = useContext(WorkspaceRailDndContext)
  useLayoutEffect(() => {
    if (!registry) {
      return
    }
    return registry.registerRightSidebar({ orderedItems, onDragEnd })
  })
  if (registry) {
    return <>{children}</>
  }
  return (
    <WorkspaceRailDndProvider>
      <RightSidebarRailDndHost orderedItems={orderedItems} onDragEnd={onDragEnd}>
        {children}
      </RightSidebarRailDndHost>
    </WorkspaceRailDndProvider>
  )
}

export function AppRailDndHost({
  getLabel,
  onDragEnd,
  children
}: AppRailDndHandler & { children: React.ReactNode }): React.JSX.Element {
  const registry = useContext(WorkspaceRailDndContext)
  useLayoutEffect(() => {
    if (!registry) {
      return
    }
    return registry.registerAppRail({ getLabel, onDragEnd })
  })
  if (registry) {
    return <>{children}</>
  }
  return (
    <WorkspaceRailDndProvider>
      <AppRailDndHost getLabel={getLabel} onDragEnd={onDragEnd}>
        {children}
      </AppRailDndHost>
    </WorkspaceRailDndProvider>
  )
}
