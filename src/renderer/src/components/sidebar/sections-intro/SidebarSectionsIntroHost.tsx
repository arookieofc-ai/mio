import { sidebarPreviewActive } from '../../../../../shared/settings/sidebar-sections-intro'
import { Suspense, useState } from 'react'
import { toast } from 'sonner'
import { lazyWithRetry as lazy } from '@/app-shell/startup/lazy-with-retry'
import { translate } from '@/i18n/i18n'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store/index'
import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import { openSidebarSectionsSettings, useSidebarSectionControls } from '../sidebar-section-controls'

const SidebarSectionsIntroCard = lazy(() =>
  import('./SidebarSectionsIntroCard').then((module) => ({
    default: module.SidebarSectionsIntroCard
  }))
)

const settingsAction = () => ({
  label: translate('appRail.intro.openSettings', 'Open Settings'),
  onClick: openSidebarSectionsSettings
})

const TOAST_ID = 'sidebar-sections-intro'

function showLaterToast(): void {
  toast(translate('settings.sidebarSections.intro.laterTitle', 'Sidebar left as it was'), {
    id: TOAST_ID,
    description: translate(
      'settings.sidebarSections.intro.laterDescription',
      'You can show or hide sections anytime in Settings › Appearance.'
    ),
    action: settingsAction()
  })
}

type IntroPatch = Partial<GlobalSettings>

async function persistIntro(patch: IntroPatch, done?: () => void): Promise<void> {
  try {
    await useAppStore.getState().updateSettingsOrThrow(patch)
  } catch {
    toast.error(
      translate(
        'settings.sidebarSections.intro.failed',
        'Could not save sidebar settings. Try again.'
      )
    )
    return
  }
  done?.()
}

/** One-time sidebar sections announcement and its live preview; mounted once in the main window. */
export function SidebarSectionsIntroHost(): React.JSX.Element | null {
  const t = useTranslate()
  const settings = useAppStore((s) => s.settings)
  const preview = sidebarPreviewActive(settings?.sidebarSectionsIntro)
  const [saving, setSaving] = useState(false)
  const blocked = useAppStore(
    (s) =>
      s.activeView !== 'terminal' ||
      s.activeContextualTourId !== null ||
      s.activeModal !== 'none' ||
      s.worktreeCardsIntroChoice !== null
  )
  function save(patch: IntroPatch, done?: () => void): void {
    if (!saving) {
      setSaving(true)
      void persistIntro(patch, done).finally(() => setSaving(false))
    }
  }
  const controls = useSidebarSectionControls(settings, (patch) => {
    save({ ...patch, sidebarSectionsIntro: 'preview' })
  })
  const offered =
    settings?.sidebarSectionsIntro === 'ready' &&
    settings.showProjectsSection === undefined &&
    settings.showBotsSection === undefined &&
    settings.showThreadsSection === undefined
  if (blocked || (!preview && !offered)) {
    return null
  }

  const { projects, bots, threads } = controls
  const rows = [
    { id: 'projects', ...projects, label: t('dashboard.sidebar.projects', 'Projects') },
    ...(bots.description ? [] : [{ id: 'bots', ...bots }]),
    { id: 'threads', ...threads }
  ]

  return (
    <Suspense fallback={null}>
      <SidebarSectionsIntroCard
        stage={preview ? 'preview' : 'intro'}
        rows={rows}
        saving={saving}
        onDismiss={() => save({ sidebarSectionsIntro: 'dismissed' }, showLaterToast)}
        onPreview={() => {
          save({ sidebarSectionsIntro: 'preview' }, () => {
            const state = useAppStore.getState()
            state.setSidebarBody('workspaces')
            state.setSidebarOpen(true)
          })
        }}
        onGoBack={() =>
          save(
            { sidebarSectionsIntro: bots.description ? 'restore-without-bots' : 'restore' },
            showLaterToast
          )
        }
        onKeep={() =>
          save({ sidebarSectionsIntro: 'dismissed' }, () => {
            toast.success(t('settings.sidebarSections.intro.keptTitle', 'Sidebar sections saved'), {
              id: TOAST_ID,
              description: t(
                'settings.sidebarSections.intro.keptDescription',
                'You can change them anytime in Settings › Appearance.'
              ),
              action: settingsAction()
            })
          })
        }
      />
    </Suspense>
  )
}
