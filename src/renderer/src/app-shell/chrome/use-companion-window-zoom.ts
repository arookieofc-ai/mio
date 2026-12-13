import { useEffect } from 'react'
import { useAppStore } from '../../store/index'
import { addAppKeyListener, removeAppKeyListener } from '@/lib/keyboard/app-keyboard-router'
import { keybindingMatchesAction } from '../../../../shared/keybindings/matching'
import { nativeZoomCommandMatchesKeybindings } from '../../../../shared/keybindings/window-shortcut-policy'
import type { UIZoomDirection } from '../../../../shared/app-lifecycle/windows/ui-zoom-level'
import { publishZoomFactor } from './ui-zoom'
import { getShortcutPlatform } from '../../lib/keyboard/shortcut-platform'
import { invokeNative, isTauriNativeHost, listenNative } from '../../web/tauri-native-host'

type ZoomActionId = 'zoom.in' | 'zoom.out' | 'zoom.reset'

const ZOOM_ACTIONS: readonly [ZoomActionId, UIZoomDirection][] = [
  ['zoom.in', 'in'],
  ['zoom.out', 'out'],
  ['zoom.reset', 'reset']
]

export function useCompanionWindowZoom(): void {
  useEffect(() => {
    if (!isTauriNativeHost()) {
      return
    }
    const offKeybindingsChanged = window.api.keybindings?.onChanged((snapshot) =>
      useAppStore.getState().setKeybindingSnapshot(snapshot)
    )
    void useAppStore.getState().fetchKeybindings()

    const platform = getShortcutPlatform()

    // A menu or shortcut step can overtake the initial read of the inherited zoom.
    let awaitingInitialZoom = true
    const target = window.__TAURI_INTERNALS__?.metadata?.currentWindow.label
    const offZoomChanged = listenNative<number>(
      'window:zoom-factor-changed',
      (factor) => {
        awaitingInitialZoom = false
        publishZoomFactor(factor)
      },
      target ? { target } : undefined
    )
    void invokeNative<number>('mio_get_zoom')
      .then((factor) => {
        if (awaitingInitialZoom) {
          publishZoomFactor(factor)
        }
      })
      .catch(() => {})

    const stepWindowZoom = (direction: UIZoomDirection): void => {
      void invokeNative('mio_step_zoom', { direction }).catch(() => {})
    }

    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || event.isComposing) {
        return
      }
      const keybindings = useAppStore.getState().keybindings
      for (const [actionId, direction] of ZOOM_ACTIONS) {
        if (keybindingMatchesAction(actionId, event, platform, keybindings, { context: 'app' })) {
          event.preventDefault()
          stepWindowZoom(direction)
          return
        }
      }
    }

    const onWheel = (event: WheelEvent): void => {
      if (event.defaultPrevented || event.deltaY === 0) {
        return
      }
      const zoomModifier = platform === 'darwin' ? event.metaKey : event.ctrlKey
      if (!zoomModifier || event.altKey) {
        return
      }
      const direction: 'in' | 'out' = event.deltaY < 0 ? 'in' : 'out'
      if (
        !nativeZoomCommandMatchesKeybindings(
          direction,
          platform,
          useAppStore.getState().keybindings,
          { context: 'app' }
        )
      ) {
        return
      }
      event.preventDefault()
      stepWindowZoom(direction)
    }

    addAppKeyListener('keydown', onKeyDown)
    window.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      awaitingInitialZoom = false
      offZoomChanged()
      removeAppKeyListener('keydown', onKeyDown)
      window.removeEventListener('wheel', onWheel)
      offKeybindingsChanged?.()
    }
  }, [])
}
