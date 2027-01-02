import React from 'react'
import { BookOpen, Files, Search, Workflow } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useAppStore } from '@/store/index'
import { cn } from '@/lib/class-names'
import { useShortcutKeyComboDetails } from '@/lib/keyboard/useShortcutLabel'
import { ShortcutKeyCombo } from '@/components/ui/ShortcutKeyCombo'
import { ContextMenu, ContextMenuTrigger } from '@/components/ui/context-menu'
import { SetupGuideSidebarEntry } from '../../setup-guide/SetupGuideSidebarEntry'
import { HideSidebarMenu, SIDEBAR_NAV_DIMMED_ICON_CLASS_NAME } from './sidebar-nav-controls'
import { useTranslate } from '@/i18n/use-translate'
import { lazyWithRetry } from '@/app-shell/startup/lazy-with-retry'
import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import { useBotsEnabled } from '@/lib/bot-catalog'
import { selectAppRailVisible, selectWorkflowPage } from '../../app-rail/app-rail-layout'
import {
  activateRailDestination,
  activateWorkbenchRailItem
} from '../../app-rail/app-rail-navigation'

export function shouldShowArtifactsButton(
  settings: Partial<Pick<GlobalSettings, 'showArtifactsButton'>> | null | undefined
): boolean {
  return settings?.showArtifactsButton === true
}

export function shouldShowSkillsButton(
  settings: Partial<Pick<GlobalSettings, 'showSkillsButton'>> | null | undefined
): boolean {
  return settings?.showSkillsButton === true
}

const LazySidebarTaskNavButton = lazyWithRetry(
  () =>
    import('./SidebarTaskNavButton').then((module) => ({
      default: module.SidebarTaskNavButton
    })),
  { reloadKey: 'sidebar-task-nav-button' }
)

const SIDEBAR_NAV_FOCUS_CLASS_NAME =
  'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-worktree-sidebar-ring'

const SidebarNav = React.memo(function SidebarNav({
  onOpenWorkflow,
  workflowButtonRef,
  searchAccessory
}: {
  onOpenWorkflow?: () => void
  workflowButtonRef?: React.Ref<HTMLButtonElement>
  searchAccessory?: React.ReactNode
}) {
  const t = useTranslate()
  const botsEnabled = useBotsEnabled()
  // Subscribe across this memo boundary; translate still handles pseudo-localization.
  useTranslation()
  const worktreePaletteShortcutCombos = useShortcutKeyComboDetails('worktree.palette')
  const openModal = useAppStore((s) => s.openModal)
  const updateSettings = useAppStore((s) => s.updateSettings)
  const activeView = useAppStore((s) => s.activeView)
  const showArtifactsButton = useAppStore((s) => shouldShowArtifactsButton(s.settings))
  const showSkillsButton = useAppStore((s) => shouldShowSkillsButton(s.settings))
  const appRailVisible = useAppStore(selectAppRailVisible)
  const artifactsActive = activeView === 'artifacts'
  const skillsActive = activeView === 'skills'
  const workflowActive = useAppStore(selectWorkflowPage)
  const openWorkflow = React.useCallback(() => {
    activateWorkbenchRailItem(useAppStore)
  }, [])
  const hideArtifactsButton = React.useCallback(() => {
    void updateSettings({ showArtifactsButton: false })
  }, [updateSettings])
  const hideSkillsButton = React.useCallback(() => {
    void updateSettings({ showSkillsButton: false })
  }, [updateSettings])

  return (
    <div
      role="navigation"
      aria-label={t('appRail.workspaces', 'Workspaces')}
      className="flex flex-col gap-0.5 px-2 pt-2 pb-1"
      data-contextual-tour-target="sidebar-navigation"
    >
      <div className="flex min-w-0 items-center gap-1">
        <button
          type="button"
          onClick={() => openModal('worktree-palette')}
          aria-label={
            botsEnabled
              ? t('bots.palette.sidebarSearchLabel', 'Search bots, workspaces, and browser tabs')
              : t(
                  'auto.components.sidebar.SidebarNav.0c3395fd32',
                  'Search worktrees and browser tabs'
                )
          }
          className={`group flex min-w-0 flex-1 items-center gap-2 rounded-md bg-worktree-sidebar-foreground/5 px-2 py-1.5 text-left text-[13px] font-medium tracking-tight text-worktree-sidebar-foreground/60 transition-colors hover:bg-worktree-sidebar-foreground/8 ${SIDEBAR_NAV_FOCUS_CLASS_NAME}`}
        >
          <Search
            className={`size-4 shrink-0 ${SIDEBAR_NAV_DIMMED_ICON_CLASS_NAME}`}
            strokeWidth={1.75}
          />
          <span className="min-w-0 flex-1 truncate">
            {t('auto.components.sidebar.SidebarNav.80611a8b10', 'Search')}
          </span>
          <span className="pointer-events-none hidden shrink-0 items-center gap-1 group-hover:flex group-focus-within:flex">
            {worktreePaletteShortcutCombos.map((combo) => (
              <ShortcutKeyCombo
                key={combo.keys.join('-')}
                keys={combo.keys}
                doubleTap={combo.doubleTap}
                className="inline-flex gap-0.5"
                keyCapClassName="min-w-4 border-worktree-sidebar-border/80 bg-worktree-sidebar-foreground/8 px-1 py-px text-[9px] text-worktree-sidebar-foreground/55 shadow-none"
                separatorClassName="text-[9px] text-worktree-sidebar-foreground/45"
              />
            ))}
          </span>
        </button>
        {searchAccessory}
      </div>
      {appRailVisible ? null : (
        <button
          ref={workflowButtonRef}
          type="button"
          onClick={onOpenWorkflow ?? openWorkflow}
          aria-current={workflowActive ? 'page' : undefined}
          className={cn(
            `flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] font-medium tracking-tight ${SIDEBAR_NAV_FOCUS_CLASS_NAME}`,
            workflowActive
              ? 'bg-worktree-sidebar-accent text-worktree-sidebar-accent-foreground'
              : 'text-worktree-sidebar-foreground/60 hover:bg-worktree-sidebar-foreground/8'
          )}
        >
          <Workflow
            className={cn('size-4 shrink-0', !workflowActive && SIDEBAR_NAV_DIMMED_ICON_CLASS_NAME)}
            strokeWidth={workflowActive ? 2.25 : 1.75}
          />
          {t('auto.components.sidebar.SidebarNav.workflow', 'Workflow')}
        </button>
      )}
      <SetupGuideSidebarEntry />
      {appRailVisible ? null : (
        <React.Suspense fallback={null}>
          <LazySidebarTaskNavButton />
        </React.Suspense>
      )}
      {showArtifactsButton && !appRailVisible ? (
        <ContextMenu>
          <ContextMenuTrigger asChild>
            <button
              type="button"
              onClick={() => activateRailDestination('artifacts')}
              aria-current={artifactsActive ? 'page' : undefined}
              className={cn(
                `flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] font-medium tracking-tight transition-colors ${SIDEBAR_NAV_FOCUS_CLASS_NAME}`,
                artifactsActive
                  ? 'bg-worktree-sidebar-accent text-worktree-sidebar-accent-foreground'
                  : 'text-worktree-sidebar-foreground/60 hover:bg-worktree-sidebar-foreground/8'
              )}
            >
              <Files
                className={cn(
                  'size-4 shrink-0',
                  !artifactsActive && SIDEBAR_NAV_DIMMED_ICON_CLASS_NAME
                )}
                strokeWidth={artifactsActive ? 2.25 : 1.75}
              />
              <span className="flex-1">
                {t('auto.components.sidebar.SidebarNav.artifacts', 'Artifacts')}
              </span>
            </button>
          </ContextMenuTrigger>
          <HideSidebarMenu onHide={hideArtifactsButton} />
        </ContextMenu>
      ) : null}
      {showSkillsButton && !appRailVisible ? (
        <ContextMenu>
          <ContextMenuTrigger asChild>
            <button
              type="button"
              onClick={() => activateRailDestination('skills')}
              aria-current={skillsActive ? 'page' : undefined}
              className={cn(
                `flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] font-medium tracking-tight transition-colors ${SIDEBAR_NAV_FOCUS_CLASS_NAME}`,
                skillsActive
                  ? 'bg-worktree-sidebar-accent text-worktree-sidebar-accent-foreground'
                  : 'text-worktree-sidebar-foreground/60 hover:bg-worktree-sidebar-foreground/8'
              )}
            >
              <BookOpen
                className={cn(
                  'size-4 shrink-0',
                  !skillsActive && SIDEBAR_NAV_DIMMED_ICON_CLASS_NAME
                )}
                strokeWidth={skillsActive ? 2.25 : 1.75}
              />
              <span className="flex-1">
                {t('auto.components.sidebar.SidebarNav.skills', 'Skills')}
              </span>
            </button>
          </ContextMenuTrigger>
          <HideSidebarMenu onHide={hideSkillsButton} />
        </ContextMenu>
      ) : null}
    </div>
  )
})

export default SidebarNav
