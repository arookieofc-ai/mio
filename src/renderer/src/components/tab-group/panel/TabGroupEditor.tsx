import { Suspense, useContext, type ComponentProps } from 'react'
import { lazyWithRetry as lazy } from '@/app-shell/startup/lazy-with-retry'
import { useTranslate } from '@/i18n/use-translate'
import { EditorDebugLaunchTarget } from '../../editor/debug/EditorDebugLaunchSlot'
import { EditorTabActionsTarget } from '../../editor/panel/header/EditorChromeSlots'

const EditorPanel = lazy(() => import('../../editor/EditorPanel'))

export function TabGroupEditor({
  actionTarget,
  debugTarget,
  ...editor
}: ComponentProps<typeof EditorPanel> & {
  actionTarget: HTMLDivElement | null
  debugTarget: HTMLDivElement | null
}) {
  const t = useTranslate()
  const workbenchLaunchTarget = useContext(EditorDebugLaunchTarget)
  const launchTarget =
    editor.isVisible && editor.isCmdSaveOwner ? (workbenchLaunchTarget ?? debugTarget) : debugTarget
  return (
    <Suspense
      fallback={
        <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
          {t('auto.components.tab.group.TabGroupPanel.814fb04c43', 'Loading editor...')}
        </div>
      }
    >
      <EditorDebugLaunchTarget value={launchTarget}>
        <EditorTabActionsTarget value={actionTarget}>
          <EditorPanel {...editor} />
        </EditorTabActionsTarget>
      </EditorDebugLaunchTarget>
    </Suspense>
  )
}
