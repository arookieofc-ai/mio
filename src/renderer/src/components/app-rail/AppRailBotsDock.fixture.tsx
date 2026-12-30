import React from 'react'
import { Bug, Files, GitBranch, House, ListChecks, MessagesSquare, Plug } from 'lucide-react'
import { dragRailItem } from '../../component-fixtures/drag-rail-item'
import { defineFixture } from '../../component-fixtures/component-fixture'
import { useAppStore } from '@/store'
import type { GlobalSettings } from '../../../../shared/settings/global-settings-types'
import {
  APP_RAIL_BOTS_DOCK_ID,
  DEFAULT_TOOLS_PANEL_SIDE,
  selectToolsPanelSide
} from '@/app-shell/workspace-docking'
import {
  RightSidebarRailDndHost,
  WorkspaceRailDndProvider
} from '@/app-shell/WorkspaceRailDndContext'
import { AppRail } from './AppRail'
import { RightSidebarSideActivityBar } from '../right-sidebar/activity-bar/RightSidebarSideActivityBar'
import type { ActivityBarItem } from '../right-sidebar/activity-bar/activity-bar-buttons'
import { activityBarSideFor } from '../right-sidebar/activity-bar/activity-bar-docking'
import {
  finishActivityBarDrag,
  SideActivityDragOverlay
} from '../right-sidebar/activity-bar/activity-bar-drag'

const HEIGHT_PX = 600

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
  const sideById = useAppStore((s) => s.activityBarSideById)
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
            inAppRail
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
          <AppRail listVisible={isBotPage} />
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
              useAppStore.getState().setActivityBarSide(tab, side, { isBotSurface: isBotPage })
            }
          />
        </div>
        <SideActivityDragOverlay items={items} />
      </RightSidebarRailDndHost>
    </WorkspaceRailDndProvider>
  )
}

function setupBots(side: 'left' | 'right'): void {
  setupStore({ botsEnabled: true })
  useAppStore.setState({
    activeView: 'terminal',
    activityBarPosition: 'side',
    activityBarSideById: { [APP_RAIL_BOTS_DOCK_ID]: side },
    sidebarBotsSelected: true,
    sidebarOpen: true,
    rightSidebarOpen: true
  })
}

async function dragBotsTo(side: 'left' | 'right'): Promise<void> {
  const bots = document.querySelector<HTMLElement>('[data-app-rail-item="bots"]')
  const target = document.querySelector<HTMLElement>(`[data-activity-bar-dock="${side}"]`)
  if (!bots || !target) {
    throw new Error('Expected a Bots button and a drop target.')
  }
  await dragRailItem(bots, target)
  if (!document.querySelector(`[data-app-rail-nav="${side}"] [data-app-rail-item="bots"]`)) {
    throw new Error(`Expected Bots on the ${side} rail after dragging.`)
  }
}

export const draggedToLeft = defineFixture({
  width: 672,
  setup: () => setupBots('right'),
  render: () => <BotsDockFrame isBotPage={false} />,
  interact: () => dragBotsTo('left')
})

export const botPageWithLeftBots = defineFixture({
  width: 672,
  setup: () => setupBots('left'),
  render: () => <BotsDockFrame isBotPage={true} />
})

export const draggedBackToRight = defineFixture({
  width: 672,
  setup: () => setupBots('left'),
  render: () => <BotsDockFrame isBotPage={true} />,
  interact: () => dragBotsTo('right')
})
