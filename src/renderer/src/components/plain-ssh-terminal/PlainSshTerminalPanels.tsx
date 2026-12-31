import { Suspense } from 'react'
import { lazyWithRetry as lazy } from '@/app-shell/startup/lazy-with-retry'
import { usePlainSshPanels } from '@/ssh/plain-ssh-terminal-panels'

const PlainSshTerminalPanelsSurface = lazy(() => import('./PlainSshTerminalPanelsSurface'))

export { plainSshUnmanagedNotice } from './plain-ssh-unmanaged-notice'

export function PlainSshTerminalPanels(): React.JSX.Element | null {
  const panels = usePlainSshPanels()
  if (panels.length === 0) {
    return null
  }
  return (
    <Suspense fallback={null}>
      <PlainSshTerminalPanelsSurface panels={panels} />
    </Suspense>
  )
}
