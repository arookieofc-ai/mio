import React from 'react'
import { Bug, Files, GitBranch, ListChecks } from 'lucide-react'
import { defineFixture } from '../../component-fixtures/component-fixture'
import { useAppStore } from '@/store'
import type { GlobalSettings } from '../../../../shared/settings/global-settings-types'
import type { ActiveRightSidebarTab } from '../../../../shared/ui-chrome/ui-chrome-types'
import {
  RightSidebarRailDndHost,
  WorkspaceRailDndProvider
} from '@/app-shell/WorkspaceRailDndContext'
import { DEFAULT_TOOLS_PANEL_SIDE } from '@/app-shell/workspace-docking'
import { AppRail } from './AppRail'
import { AppRailPopupSide } from './app-rail-popup-side'
import { RightSidebarSideActivityBar } from '../right-sidebar/activity-bar/RightSidebarSideActivityBar'
import type { ActivityBarItem } from '../right-sidebar/activity-bar/activity-bar-buttons'
import {
  finishActivityBarDrag,
  SideActivityDragOverlay
} from '../right-sidebar/activity-bar/activity-bar-drag'

// Tall enough for every page plus "…"; the short one folds into More.
const TALL_PX = 420
const SHORT_PX = 200

function RailFrame({ height }: { height: number }): React.JSX.Element {
  return (
    <div className="flex bg-background" style={{ height }}>
      <AppRail listVisible />
      <div className="w-[220px] bg-worktree-sidebar" />
    </div>
  )
}

// The web bridge has no runtime here; echo writes back so toggles land in the store as they do in the app.
function echoSettingsWrites(overrides: Partial<GlobalSettings> = {}): void {
  useAppStore.setState((state) =>
    state.settings
      ? { settings: { ...state.settings, experimentalAppRail: true, ...overrides } }
      : {}
  )
  window.api.settings.set = async (updates) => {
    const current = useAppStore.getState().settings
    if (!current) {
      throw new Error('The fixture store has no settings to update.')
    }
    return { ...current, ...updates }
  }
}

function click(selector: string): void {
  const element = document.querySelector<HTMLElement>(selector)
  element?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }))
  element?.click()
}

const openCustomize = (): void => click('[data-app-rail-item="customize"]')

const FIXTURE_ACTIVITY_ITEMS: ActivityBarItem[] = [
  { id: 'explorer', icon: Files, title: 'Explorer', shortcut: '' },
  { id: 'source-control', icon: GitBranch, title: 'Source Control', shortcut: '' },
  { id: 'checks', icon: ListChecks, title: 'Checks', shortcut: '' },
  { id: 'debug', icon: Bug, title: 'Debug', shortcut: '' }
]

function RightDockedToolsFrame({
  height,
  rightItemIds
}: {
  height: number
  rightItemIds: readonly ActiveRightSidebarTab[]
}): React.JSX.Element {
  const rightSet = React.useMemo(() => new Set(rightItemIds), [rightItemIds])
  const leftItems = React.useMemo(
    () => FIXTURE_ACTIVITY_ITEMS.filter((item) => !rightSet.has(item.id)),
    [rightSet]
  )
  const rightItems = React.useMemo(
    () => FIXTURE_ACTIVITY_ITEMS.filter((item) => rightSet.has(item.id)),
    [rightSet]
  )
  return (
    <WorkspaceRailDndProvider>
      <RightSidebarRailDndHost
        orderedItems={FIXTURE_ACTIVITY_ITEMS}
        onDragEnd={(event) =>
          finishActivityBarDrag(
            event,
            FIXTURE_ACTIVITY_ITEMS,
            null,
            DEFAULT_TOOLS_PANEL_SIDE,
            false,
            false
          )
        }
      >
        <div className="flex bg-background" style={{ height, width: 320 }}>
          <RightSidebarSideActivityBar
            side="left"
            items={leftItems}
            allItems={FIXTURE_ACTIVITY_ITEMS}
            effectiveTab={null}
            isBotPage={false}
            checksStatus="failure"
            onSelect={() => undefined}
            onUseTop={() => undefined}
            onMoveItem={() => undefined}
          />
          <div className="min-w-0 flex-1 bg-background" />
          <div data-fixture-right-tools-dock="" className="relative flex min-h-0 shrink-0" />
          <div className="flex min-h-0 shrink-0 flex-col">
            <AppRailPopupSide.Provider value="left">
              <AppRail listVisible={false} />
            </AppRailPopupSide.Provider>
          </div>
          <RightSidebarSideActivityBar
            side="right"
            inAppRail
            items={rightItems}
            allItems={FIXTURE_ACTIVITY_ITEMS}
            effectiveTab={null}
            isBotPage={false}
            checksStatus="failure"
            onSelect={() => undefined}
            onUseTop={() => undefined}
            onMoveItem={() => undefined}
          />
        </div>
        <SideActivityDragOverlay items={FIXTURE_ACTIVITY_ITEMS} />
      </RightSidebarRailDndHost>
    </WorkspaceRailDndProvider>
  )
}

export const tall = defineFixture({
  width: 300,
  setup: () => echoSettingsWrites(),
  render: () => <RailFrame height={TALL_PX} />
})

export const customizeOpen = defineFixture({
  width: 300,
  setup: () => echoSettingsWrites(),
  render: () => <RailFrame height={TALL_PX} />,
  interact: openCustomize
})

export const skillsOn = defineFixture({
  width: 300,
  setup: () => echoSettingsWrites({ showSkillsButton: true }),
  render: () => <RailFrame height={TALL_PX} />,
  interact: openCustomize
})

export const shortFolded = defineFixture({
  width: 300,
  setup: () => echoSettingsWrites(),
  render: () => <RailFrame height={SHORT_PX} />
})

export const shortMoreOpen = defineFixture({
  width: 420,
  setup: () => echoSettingsWrites(),
  render: () => <RailFrame height={SHORT_PX} />,
  interact: async () => {
    click('[data-app-rail-item="more"]')
    await new Promise((resolve) => setTimeout(resolve, 50))
    const sub = Array.from(
      document.querySelectorAll<HTMLElement>('[data-slot="dropdown-menu-sub-trigger"]')
    ).find((element) => element.textContent?.includes('Customize'))
    sub?.focus()
    sub?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
  }
})

export const withRightDockedTools = defineFixture({
  width: 320,
  setup: () => echoSettingsWrites(),
  render: () => <RightDockedToolsFrame height={TALL_PX} rightItemIds={['checks']} />,
  interact: () => {
    const rightDock = document.querySelector<HTMLElement>('[data-fixture-right-tools-dock]')
    const appRail = document.querySelector<HTMLElement>('[data-app-rail-nav="right"]')
    const workspaces = appRail?.querySelector<HTMLElement>('[data-app-rail-item="workspaces"]')
    const checks = appRail?.querySelector<HTMLElement>('[data-activity-item-id="checks"]')
    if (!rightDock || !appRail || !workspaces || !checks) {
      throw new Error('Expected AppRail to host the right-docked Checks button.')
    }
    const rightDockWidth = rightDock.getBoundingClientRect().width
    if (rightDockWidth !== 0) {
      throw new Error(
        `Expected standalone right tools dock to stay 0px wide, got ${rightDockWidth}.`
      )
    }
    const appRailWidth = appRail.getBoundingClientRect().width
    if (Math.abs(appRailWidth - 40) > 0.5) {
      throw new Error(`Expected single 40px right AppRail, got ${appRailWidth}.`)
    }
    const wsRect = workspaces.getBoundingClientRect()
    const checksRect = checks.getBoundingClientRect()
    const deltaX = Math.abs(
      wsRect.left + wsRect.width / 2 - (checksRect.left + checksRect.width / 2)
    )
    if (deltaX > 0.5) {
      throw new Error(
        `Expected Checks button aligned horizontally with Workspaces, off by ${deltaX}px.`
      )
    }
  }
})

export const shortWithRightDockedTools = defineFixture({
  width: 320,
  setup: () => {
    echoSettingsWrites()
    useAppStore.setState({
      appRailOrder: ['tool:checks', 'workspaces', 'chat', 'workbench', 'tool:source-control'],
      activityBarPosition: 'side'
    })
  },
  render: () => <RightDockedToolsFrame height={240} rightItemIds={['checks', 'source-control']} />,
  interact: () => {
    const appRail = document.querySelector<HTMLElement>('[data-app-rail-nav="right"]')
    const more = appRail?.querySelector<HTMLElement>('[data-app-rail-item="more"]')
    const account = appRail?.querySelector<HTMLElement>('[data-app-rail-item="account"]')
    const checks = appRail?.querySelector<HTMLElement>('[data-activity-item-id="checks"]')
    if (!appRail || !more || !account || !checks) {
      throw new Error(
        'Expected short unified AppRail to keep top tool visible, fold overflow into More, and keep Account pinned.'
      )
    }
    if (more.getBoundingClientRect().bottom > account.getBoundingClientRect().top) {
      throw new Error('Expected unified rail items and More to stay above Account without overlap.')
    }
  }
})

async function dragRailItem(source: HTMLElement, target: HTMLElement): Promise<void> {
  const from = source.getBoundingClientRect()
  const to = target.getBoundingClientRect()
  const startX = from.left + from.width / 2
  const startY = from.top + from.height / 2
  const endX = to.left + to.width / 2
  const endY = to.top + to.height / 2
  const stepY = startY + (endY >= startY ? 10 : -10)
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
      clientX: startX,
      clientY: stepY
    })
  )
  await new Promise((resolve) => requestAnimationFrame(resolve))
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

export const dragReordered = defineFixture({
  width: 300,
  setup: () => {
    echoSettingsWrites({ botsEnabled: true })
    useAppStore.setState({ appRailOrder: [], activityBarSideById: {} })
  },
  render: () => <RailFrame height={TALL_PX} />,
  interact: async () => {
    const readOrder = (): string[] =>
      Array.from(document.querySelectorAll<HTMLElement>('[data-app-rail-item]'))
        .map((node) => node.getAttribute('data-app-rail-item') ?? '')
        .filter((id) => id && id !== 'more' && id !== 'customize' && id !== 'account')
    const tasks = document.querySelector<HTMLElement>('[data-app-rail-item="tasks"]')
    const workspaces = document.querySelector<HTMLElement>('[data-app-rail-item="workspaces"]')
    if (!tasks || !workspaces) {
      throw new Error('Expected Tasks and Workspaces icons before drag.')
    }
    await dragRailItem(tasks, workspaces)
    const afterFirst = readOrder()
    if (afterFirst[0] !== 'tasks' || afterFirst[1] !== 'workspaces') {
      throw new Error(`Expected Tasks moved above Workspaces, got: ${afterFirst.join(', ')}`)
    }
    const bots = document.querySelector<HTMLElement>('[data-app-rail-item="bots"]')
    const automations = document.querySelector<HTMLElement>('[data-app-rail-item="automations"]')
    if (!bots || !automations) {
      throw new Error('Expected Bots and Automations icons before second drag.')
    }
    await dragRailItem(bots, automations)
    const afterSecond = readOrder()
    if (afterSecond.indexOf('bots') <= afterSecond.indexOf('automations')) {
      throw new Error(`Expected Bots moved below Automations, got: ${afterSecond.join(', ')}`)
    }
    const persisted = useAppStore.getState().appRailOrder
    if (persisted[0] !== 'tasks' || persisted.indexOf('bots') <= persisted.indexOf('automations')) {
      throw new Error(`Expected appRailOrder to persist both drags, got: ${persisted.join(', ')}`)
    }
  }
})

export const toolDraggedAboveWorkspaces = defineFixture({
  width: 320,
  setup: () => {
    echoSettingsWrites()
    useAppStore.setState({
      appRailOrder: [],
      activityBarOrder: [],
      activityBarPosition: 'side',
      activityBarSideById: {}
    })
  },
  render: () => (
    <RightDockedToolsFrame height={560} rightItemIds={['source-control', 'explorer']} />
  ),
  interact: async () => {
    const appRail = document.querySelector<HTMLElement>('[data-app-rail-nav="right"]')
    const explorer = appRail?.querySelector<HTMLElement>('[data-activity-item-id="explorer"]')
    const workspaces = appRail?.querySelector<HTMLElement>('[data-app-rail-item="workspaces"]')
    if (!appRail || !explorer || !workspaces) {
      throw new Error('Expected Explorer tool and Workspaces entry in unified AppRail before drag.')
    }
    await dragRailItem(explorer, workspaces)
    const buttons = Array.from(
      appRail.querySelectorAll<HTMLElement>('[data-app-rail-item], [data-activity-item-id]')
    ).map(
      (node) =>
        node.getAttribute('data-activity-item-id') ?? node.getAttribute('data-app-rail-item')
    )
    if (buttons[0] !== 'explorer' || buttons[1] !== 'workspaces') {
      throw new Error(
        `Expected Explorer dragged above Workspaces in unified rail, got: ${buttons.join(', ')}`
      )
    }
    const persisted = useAppStore.getState().appRailOrder
    if (persisted[0] !== 'tool:explorer' || persisted[1] !== 'workspaces') {
      throw new Error(
        `Expected appRailOrder to persist tool:explorer above workspaces, got: ${persisted.join(', ')}`
      )
    }
  }
})
