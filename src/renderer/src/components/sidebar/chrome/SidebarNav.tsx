import React from 'react'
import { BookOpen, EyeOff, Search, Smartphone } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useAppStore } from '@/store/index'
import { cn } from '@/lib/class-names'
import { useShortcutKeyComboDetails } from '@/lib/keyboard/useShortcutLabel'
import { ShortcutKeyCombo } from '@/components/ui/ShortcutKeyCombo'
import { useMobileSidebarOnboardingBadge } from './mobile-sidebar-onboarding-badge'
import { ContextMenu, ContextMenuTrigger } from '@/components/ui/context-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { SetupGuideSidebarEntry } from '../../setup-guide/SetupGuideSidebarEntry'
import { HideSidebarMenu, SIDEBAR_NAV_DIMMED_ICON_CLASS_NAME } from './sidebar-nav-controls'
import { useTranslate } from '@/i18n/use-translate'
import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import { useBotsEnabled } from '@/lib/bot-catalog'
import { selectAppRailVisible } from '../../app-rail/app-rail-layout'
import { activateRailDestination } from '../../app-rail/app-rail-navigation'

export function shouldShowMobileButton(
  settings: Partial<Pick<GlobalSettings, 'showMobileButton'>> | null | undefined
): boolean {
  return settings?.showMobileButton === true
}

export function shouldShowSkillsButton(
  settings: Partial<Pick<GlobalSettings, 'showSkillsButton'>> | null | undefined
): boolean {
  return settings?.showSkillsButton === true
}

const SIDEBAR_NAV_FOCUS_CLASS_NAME =
  'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-worktree-sidebar-ring'

const SidebarNav = React.memo(function SidebarNav({
  searchAccessory
}: {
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
  const showMobileButton = useAppStore((s) => shouldShowMobileButton(s.settings))
  const showSkillsButton = useAppStore((s) => shouldShowSkillsButton(s.settings))
  const appRailVisible = useAppStore(selectAppRailVisible)
  const mobileActive = activeView === 'mobile'
  const skillsActive = activeView === 'skills'
  // The badge's paired-device lookup runs only while the list shows the Mobile row.
  const mobileOnboardingBadge = useMobileSidebarOnboardingBadge(showMobileButton && !appRailVisible)
  const hideMobileButton = React.useCallback(() => {
    void updateSettings({ showMobileButton: false })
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
      <SetupGuideSidebarEntry />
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
      {showMobileButton && !appRailVisible ? (
        <ContextMenu>
          <ContextMenuTrigger asChild>
            <div
              className={cn(
                'group flex w-full items-center rounded-md text-[13px] font-medium tracking-tight transition-colors',
                mobileActive
                  ? 'bg-worktree-sidebar-accent text-worktree-sidebar-accent-foreground'
                  : 'text-worktree-sidebar-foreground/60 hover:bg-worktree-sidebar-foreground/8'
              )}
            >
              <button
                type="button"
                onClick={() => {
                  mobileOnboardingBadge.dismiss()
                  activateRailDestination('mobile')
                }}
                aria-current={mobileActive ? 'page' : undefined}
                className={`flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-left ${SIDEBAR_NAV_FOCUS_CLASS_NAME}`}
              >
                <Smartphone
                  className={cn(
                    'size-4 shrink-0',
                    !mobileActive && SIDEBAR_NAV_DIMMED_ICON_CLASS_NAME
                  )}
                  strokeWidth={mobileActive ? 2.25 : 1.75}
                />
                <span className="min-w-0 flex-1 truncate">
                  {t('auto.components.sidebar.SidebarNav.1b5c41caee', 'Mio Mobile')}
                </span>
                {mobileOnboardingBadge.visible ? (
                  <span className="shrink-0 rounded-full bg-primary px-1.5 py-px text-[10px] font-semibold text-primary-foreground">
                    {t('auto.components.sidebar.SidebarNav.c86d83b5c3', 'New')}
                  </span>
                ) : null}
              </button>
              {mobileOnboardingBadge.hasPairedDevice ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      className={cn(
                        'mr-1 inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-worktree-sidebar-foreground/55 transition-colors hover:bg-worktree-sidebar-foreground/10 hover:text-worktree-sidebar-foreground',
                        SIDEBAR_NAV_FOCUS_CLASS_NAME,
                        mobileActive &&
                          'text-worktree-sidebar-accent-foreground/70 hover:text-worktree-sidebar-accent-foreground'
                      )}
                      onClick={(event) => {
                        event.stopPropagation()
                        hideMobileButton()
                      }}
                      aria-label={t(
                        'auto.components.sidebar.SidebarNav.d599269755',
                        'Hide from sidebar'
                      )}
                    >
                      <EyeOff className="size-3.5" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="top" sideOffset={4}>
                    {t('auto.components.sidebar.SidebarNav.d599269755', 'Hide from sidebar')}
                  </TooltipContent>
                </Tooltip>
              ) : null}
            </div>
          </ContextMenuTrigger>
          <HideSidebarMenu onHide={hideMobileButton} />
        </ContextMenu>
      ) : null}
    </div>
  )
})

export default SidebarNav
