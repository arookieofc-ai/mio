import React, { useState } from 'react'
import { toast } from 'sonner'
import { lazyWithRetry } from '@/app-shell/startup/lazy-with-retry'
import { useMountedRef } from '@/hooks/useMountedRef'
import { useTranslate } from '@/i18n/use-translate'
import type * as SidebarFeedbackDialogModule from '../sidebar-feedback/SidebarFeedbackDialog'
import { ConfirmationDialogContext } from '@/components/dismiss/confirmation/confirmation-dialog-context'
import { useAppStore } from '@/store/index'
import { HelpMenuItems, MilestonesMenuItemContent } from './HelpMenuItems'
import { restartMioWithAgentGuard } from './help-menu-restart'

// Keep feedback off the boot graph; menu warming and selection share the same lazy module entry.
const loadSidebarFeedbackDialog = (): Promise<typeof SidebarFeedbackDialogModule> =>
  import('../sidebar-feedback/SidebarFeedbackDialog')

const SidebarFeedbackDialog = lazyWithRetry(
  () => loadSidebarFeedbackDialog().then((module) => ({ default: module.SidebarFeedbackDialog })),
  { reloadKey: 'sidebar-feedback-dialog' }
)

export type SetupMilestones = { done: number; total: number }

/** Help's Milestones row (opens the setup guide). `badge` shows done/total as text (the rail's account menu). */
export function MilestonesMenuItem({
  milestones,
  progress = 'ring'
}: {
  milestones: SetupMilestones
  progress?: 'ring' | 'badge'
}): React.JSX.Element {
  return <MilestonesMenuItemContent milestones={milestones} progress={progress} />
}

/** Help's menu rows and feedback dialog, so the same Help can open from its own button or as a More submenu. */
export type HelpMenuController = {
  items: React.ReactNode
  dialog: React.ReactNode
  handleMenuOpenChange: (open: boolean) => void
}

/** `grouped`: links in one group, then updates + restart (the rail's account menu, which has its own groups above). */
export type HelpMenuDividers = 'default' | 'grouped'

export function useHelpMenuController(
  milestones: SetupMilestones | null,
  dividers: HelpMenuDividers = 'default'
): HelpMenuController {
  const [feedbackOpen, setFeedbackOpen] = useState(false)
  // Retain the mounted dialog through its closing animation.
  const [feedbackDialogMounted, setFeedbackDialogMounted] = useState(false)
  const t = useTranslate()
  const [isRestartingMio, setIsRestartingMio] = useState(false)
  const lastShowOnboardingAtRef = React.useRef(0)
  const mountedRef = useMountedRef()
  const confirm = React.useContext(ConfirmationDialogContext)

  const restartMio = (): void => {
    setIsRestartingMio(true)
    toast.info(t('auto.components.sidebar.SidebarSettingsHelpMenu.5161eef55d', 'Restarting Mio…'))
    void window.api.app.restart().catch((error) => {
      if (mountedRef.current) {
        setIsRestartingMio(false)
        toast.error(
          t('auto.components.sidebar.SidebarSettingsHelpMenu.4e8f5710d3', "Couldn't restart Mio."),
          { description: error instanceof Error ? error.message : undefined }
        )
      }
    })
  }

  // Owned here, not by the menu items: selecting Restart closes the menu and unmounts the items,
  // so a failure handled there would never clear isRestartingMio or show the error.
  const handleRestartMio = (): void => {
    if (isRestartingMio) {
      return
    }
    const hasActiveAgents = useAppStore.getState().agentStatusByPaneKey.projection.hasActiveAgents()
    void restartMioWithAgentGuard({
      hasActiveAgents,
      confirm,
      confirmation: {
        title: t(
          'auto.components.sidebar.SidebarSettingsHelpMenu.restartWhileAgentsRunningTitle',
          'Restart Mio while agents are running?'
        ),
        description: t(
          'auto.components.sidebar.SidebarSettingsHelpMenu.restartWhileAgentsRunningDescription',
          'Running agents will be interrupted when Mio restarts. Resume them after Mio opens again.'
        ),
        confirmLabel: t(
          'auto.components.sidebar.SidebarSettingsHelpMenu.restartConfirm',
          'Restart Mio'
        ),
        cancelLabel: t('common.cancel', 'Cancel'),
        confirmVariant: 'destructive',
        initialFocus: 'cancel'
      },
      restart: () => {
        if (mountedRef.current) {
          restartMio()
        }
      }
    }).then((result) => {
      if (result === 'confirmation-unavailable' && mountedRef.current) {
        toast.error(
          t(
            'auto.components.sidebar.SidebarSettingsHelpMenu.restartConfirmationUnavailable',
            'Restart confirmation is unavailable while agents are running.'
          )
        )
      }
    })
  }

  const handleMenuOpenChange = (open: boolean): void => {
    if (open) {
      // Warm while users read the menu so feedback is loaded before selection.
      void loadSidebarFeedbackDialog().catch(() => {})
    }
  }

  const handleOpenFeedback = (): void => {
    setFeedbackDialogMounted(true)
    setFeedbackOpen(true)
  }

  return {
    items: (
      <HelpMenuItems
        milestones={milestones}
        dividers={dividers}
        isRestartingMio={isRestartingMio}
        onRestartMio={handleRestartMio}
        onOpenFeedback={handleOpenFeedback}
        lastShowOnboardingAtRef={lastShowOnboardingAtRef}
      />
    ),
    dialog: (
      <>
        {feedbackDialogMounted ? (
          <React.Suspense fallback={null}>
            <SidebarFeedbackDialog open={feedbackOpen} onOpenChange={setFeedbackOpen} />
          </React.Suspense>
        ) : null}
      </>
    ),
    handleMenuOpenChange
  }
}
