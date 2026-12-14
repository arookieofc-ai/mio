import React from 'react'
import { createPortal } from 'react-dom'
import { Bug, Files, GitBranch, House, ListChecks, MessagesSquare, Plug } from 'lucide-react'
import { defineFixture } from '../../component-fixtures/component-fixture'
import { useAppStore } from '@/store'
import type { GlobalSettings } from '../../../../shared/settings/global-settings-types'
import {
  APP_RAIL_BOTS_DOCK_ID,
  DEFAULT_TOOLS_PANEL_SIDE,
  selectBotsDockedLeft,
  selectToolsPanelSide
} from '@/app-shell/workspace-docking'
import {
  RightSidebarRailDndHost,
  WorkspaceRailDndProvider
} from '@/app-shell/WorkspaceRailDndContext'
import { AppRail } from './AppRail'
import { AppRailPopupSide } from './app-rail-popup-side'
import {
  RightSidebarSideActivityBar,
  useDockedLeftBotsRailEntry
} from '../right-sidebar/activity-bar/RightSidebarSideActivityBar'
import type { ActivityBarItem } from '../right-sidebar/activity-bar/activity-bar-buttons'
import { activityBarSideFor } from '../right-sidebar/activity-bar/activity-bar-docking'
import {
  finishActivityBarDrag,
  SideActivityDragOverlay
} from '../right-sidebar/activity-bar/activity-bar-drag'

const HEIGHT_PX = 420

const WORKSPACE_ITEMS: ActivityBarItem[] = [
  { id: 'explorer', icon: Files, title: 'Explorer', shortcut: '' },
  { id: 'source-control', icon: GitBranch, title: 'Source Control', shortcut: '' },
  { id: 'checks', icon: ListChecks, title: 'Checks', shortcut: '' },
  { id: 'debug', icon: Bug, title: 'Debug', shortcut: '' }
]

const BOT_ITEMS: ActivityBarItem[] = [
  { id: 'bot-activity', icon: House, title: 'Home', shortcut: '' },
  { id: 'bot-connectors', icon: Plug, title: 'Connectors', shortcut: '' },
  { id: 'bot-chats', icon: MessagesSquare, title: 'Chats', shortcut: '' },
  { id: 'explorer', icon: Files, title: 'Files', shortcut: '' }
]

function setupStore(overrides: Partial<GlobalSettings> = {}): void {
  useAppStore.setState((state) =>
    state.settings
      ? { settings: { ...state.settings, experimentalAppRail: true, ...overrides } }
      : {}
  )
}

function BotsDockFrame({ isBotPage }: { isBotPage: boolean }): React.JSX.Element {
  const [rightRailToolsDock, setRightRailToolsDock] = React.useState<HTMLDivElement | null>(null)
  const sideById = useAppStore((s) => s.activityBarSideById)
  const dockedLeftBots = useDockedLeftBotsRailEntry(true)
  const items = isBotPage ? BOT_ITEMS : WORKSPACE_ITEMS
  const leftItems = items.filter(
    (item) => activityBarSideFor(item.id, sideById, DEFAULT_TOOLS_PANEL_SIDE, isBotPage) === 'left'
  )
  const rightItems = items.filter(
    (item) => activityBarSideFor(item.id, sideById, DEFAULT_TOOLS_PANEL_SIDE, isBotPage) === 'right'
  )
  const toolsSide = useAppStore((s) =>
    selectToolsPanelSide({
      ...s,
      rightSidebarEffectiveTab: isBotPage ? 'bot-activity' : 'explorer',
      rightSidebarIsBotSurface: isBotPage
    })
  )
  return (
    <WorkspaceRailDndProvider>
      <RightSidebarRailDndHost
        orderedItems={items}
        onDragEnd={(event) =>
          finishActivityBarDrag(event, items, null, DEFAULT_TOOLS_PANEL_SIDE, isBotPage, isBotPage)
        }
      >
        <div
          className="flex bg-background text-xs text-foreground"
          style={{ height: HEIGHT_PX, width: 640 }}
        >
          <RightSidebarSideActivityBar
            side="left"
            items={leftItems}
            allItems={items}
            effectiveTab={isBotPage && toolsSide === 'left' ? 'bot-activity' : null}
            isBotPage={isBotPage}
            checksStatus={null}
            dockedBots={dockedLeftBots}
            onSelect={() => undefined}
            onUseTop={() => undefined}
            onMoveItem={(tab, side) =>
              useAppStore.getState().setActivityBarSide(tab, side, { isBotSurface: isBotPage })
            }
          />
          {isBotPage && toolsSide === 'left' ? (
            <div className="flex w-[150px] shrink-0 items-center justify-center border-r border-border bg-sidebar">
              Bot Home
            </div>
          ) : null}
          <div className="flex min-w-0 flex-1 items-center justify-center bg-background text-muted-foreground">
            {isBotPage ? 'Bot Main Chat' : 'Workspace'}
          </div>
          {isBotPage ? (
            <div className="flex w-[140px] shrink-0 items-center justify-center border-l border-worktree-sidebar-border bg-worktree-sidebar">
              Bots List
            </div>
          ) : null}
          {isBotPage && toolsSide === 'right' ? (
            <div
              data-fixture-bot-right-panel=""
              className="flex w-[150px] shrink-0 items-center justify-center border-l border-border bg-sidebar"
            >
              Bot Home
            </div>
          ) : null}
          <div className="flex min-h-0 shrink-0 flex-col">
            <AppRailPopupSide.Provider value="left">
              <AppRail listVisible={isBotPage} toolsDockRef={setRightRailToolsDock} />
            </AppRailPopupSide.Provider>
          </div>
          {rightRailToolsDock
            ? createPortal(
                <RightSidebarSideActivityBar
                  side="right"
                  inAppRail
                  items={rightItems}
                  allItems={items}
                  effectiveTab={isBotPage && toolsSide === 'right' ? 'bot-activity' : null}
                  isBotPage={isBotPage}
                  checksStatus={null}
                  onSelect={() => undefined}
                  onUseTop={() => undefined}
                  onMoveItem={(tab, side) =>
                    useAppStore
                      .getState()
                      .setActivityBarSide(tab, side, { isBotSurface: isBotPage })
                  }
                />,
                rightRailToolsDock
              )
            : null}
        </div>
        <SideActivityDragOverlay items={items} />
      </RightSidebarRailDndHost>
    </WorkspaceRailDndProvider>
  )
}

async function dragPointer(source: HTMLElement, target: HTMLElement): Promise<void> {
  const from = source.getBoundingClientRect()
  const to = target.getBoundingClientRect()
  const startX = from.left + from.width / 2
  const startY = from.top + from.height / 2
  const endX = to.left + to.width / 2
  const endY = to.top + to.height / 2
  source.dispatchEvent(
    new PointerEvent('pointerdown', {
      bubbles: true,
      button: 0,
      isPrimary: true,
      pointerId: 1,
      clientX: startX,
      clientY: startY
    })
  )
  await new Promise((resolve) => requestAnimationFrame(resolve))
  document.dispatchEvent(
    new PointerEvent('pointermove', {
      bubbles: true,
      isPrimary: true,
      pointerId: 1,
      clientX: startX - 10,
      clientY: startY
    })
  )
  await new Promise((resolve) => requestAnimationFrame(resolve))
  document.dispatchEvent(
    new PointerEvent('pointermove', {
      bubbles: true,
      isPrimary: true,
      pointerId: 1,
      clientX: endX,
      clientY: endY
    })
  )
  await new Promise((resolve) => requestAnimationFrame(resolve))
  document.dispatchEvent(
    new PointerEvent('pointerup', {
      bubbles: true,
      isPrimary: true,
      pointerId: 1,
      clientX: endX,
      clientY: endY
    })
  )
  await new Promise((resolve) => setTimeout(resolve, 40))
}

export const draggedToLeft = defineFixture({
  width: 640,
  setup: () => {
    setupStore({ botsEnabled: true })
    useAppStore.setState({
      activeView: 'terminal',
      activityBarPosition: 'side',
      activityBarSideById: {},
      sidebarBotsSelected: true,
      sidebarOpen: true
    })
  },
  render: () => <BotsDockFrame isBotPage={false} />,
  interact: async () => {
    const appRail = document.querySelector<HTMLElement>('[data-app-rail-nav="right"]')
    const leftDock = document.querySelector<HTMLElement>('[data-activity-bar-dock="left"]')
    const botsInAppRail = appRail?.querySelector<HTMLElement>('[data-app-rail-item="bots"]')
    if (!appRail || !leftDock || !botsInAppRail) {
      throw new Error('Expected Bots button in AppRail and left tools dock before drag.')
    }
    await dragPointer(botsInAppRail, leftDock)
    if (!selectBotsDockedLeft(useAppStore.getState())) {
      throw new Error('Expected dragging Bots to the left rail to dock Bots on the left.')
    }
    const botsOnLeft = leftDock.querySelector<HTMLElement>(
      `[data-activity-item-id="${APP_RAIL_BOTS_DOCK_ID}"]`
    )
    if (!botsOnLeft || appRail.querySelector('[data-app-rail-item="bots"]')) {
      throw new Error('Expected Bots button to move from right AppRail into left tools rail.')
    }
  }
})

export const botPageWithLeftBots = defineFixture({
  width: 640,
  setup: () => {
    setupStore({ botsEnabled: true })
    useAppStore.setState({
      activeView: 'terminal',
      activityBarPosition: 'side',
      activityBarSideById: { [APP_RAIL_BOTS_DOCK_ID]: 'left' },
      sidebarBotsSelected: true,
      sidebarOpen: true,
      rightSidebarOpen: true
    })
  },
  render: () => <BotsDockFrame isBotPage={true} />,
  interact: async () => {
    const leftDock = document.querySelector<HTMLElement>('[data-activity-bar-dock="left"]')
    const appRail = document.querySelector<HTMLElement>('[data-app-rail-nav="right"]')
    const rightPanel = document.querySelector<HTMLElement>('[data-fixture-bot-right-panel]')
    const homeOnRight = appRail?.querySelector<HTMLElement>(
      '[data-activity-item-id="bot-activity"]'
    )
    const botsOnLeft = leftDock?.querySelector<HTMLElement>(
      `[data-activity-item-id="${APP_RAIL_BOTS_DOCK_ID}"]`
    )
    if (!leftDock || !appRail || !rightPanel || !homeOnRight || !botsOnLeft) {
      throw new Error(
        'Expected Bots icon on left rail and Bot Home panel + icons on right rail when Bots is docked left.'
      )
    }
  }
})

export const draggedBackToRight = defineFixture({
  width: 640,
  setup: () => {
    setupStore({ botsEnabled: true })
    useAppStore.setState({
      activeView: 'terminal',
      activityBarPosition: 'side',
      activityBarSideById: { [APP_RAIL_BOTS_DOCK_ID]: 'left' },
      sidebarBotsSelected: true,
      sidebarOpen: true,
      rightSidebarOpen: true
    })
  },
  render: () => <BotsDockFrame isBotPage={true} />,
  interact: async () => {
    const leftDock = document.querySelector<HTMLElement>('[data-activity-bar-dock="left"]')
    const appRail = document.querySelector<HTMLElement>('[data-app-rail-nav="right"]')
    const botsOnLeft = leftDock?.querySelector<HTMLElement>(
      `[data-activity-item-id="${APP_RAIL_BOTS_DOCK_ID}"]`
    )
    if (!leftDock || !appRail || !botsOnLeft) {
      throw new Error('Expected Bots button on left rail before dragging back right.')
    }
    await dragPointer(botsOnLeft, appRail)
    if (selectBotsDockedLeft(useAppStore.getState())) {
      throw new Error('Expected dragging Bots back to AppRail to restore right docking.')
    }
    if (!appRail.querySelector('[data-app-rail-item="bots"]')) {
      throw new Error('Expected Bots button to reappear in AppRail after drag.')
    }
    if (!leftDock.querySelector('[data-activity-item-id="bot-activity"]')) {
      throw new Error('Expected Bot Home tab to return to the left rail when Bots returns right.')
    }
  }
})
