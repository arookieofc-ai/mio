import {
  hydrateBrowserDrivers,
  setDriverForBrowserPage
} from '@/runtime/browser/ownership/browser-mobile-driver-store'
import { registerBrowserRemoteViewerIpcBridge } from '../browser/browser-remote-viewer-ipc-bridge'
import {
  applyClientHostedBrowserRows,
  hydrateClientHostedBrowserRows
} from '@/runtime/browser/client-hosting/client-hosted-browser-row-state'
import { setDriverForPty, hydrateDrivers } from '@/lib/pane-manager/mobile-driver-state'
import {
  setFitOverride,
  hydrateOverrides
} from '@/lib/pane-manager/terminal-fit/mobile-fit-overrides'
import { applyNativeChatLaunchDraftResolved } from '@/runtime/native-chat/launch-drafts/native-chat-launch-draft-runtime-resolution'
import { useAppStore } from '../../../store/index'

const MAX_PENDING_MOBILE_STATE_EVENTS = 300

// Subscribe before reading snapshots. Each independent snapshot group replays its pushes in order.
function createHydrationQueue(hydrated = false) {
  const pending: (() => void)[] = []
  let disposed = false

  function replay(): void {
    hydrated = true
    for (const apply of pending) {
      apply()
    }
    pending.length = 0
  }

  return {
    dispatch(apply: () => void) {
      if (hydrated) {
        apply()
        return
      }
      pending.push(apply)
      if (pending.length > MAX_PENDING_MOBILE_STATE_EVENTS) {
        pending.shift()
      }
    },
    hydrate<T>(snapshot: Promise<T>, apply: (value: T) => void, failure: string) {
      void snapshot
        .then((value) => {
          if (!disposed) {
            apply(value)
            replay()
          }
        })
        .catch((error: unknown) => {
          if (!disposed) {
            console.error(failure, error)
            replay()
          }
        })
    },
    dispose() {
      disposed = true
      pending.length = 0
    }
  }
}

export function registerMobileDriverIpcBridge(
  unsubs: (() => void)[],
  isRuntimeEnvironmentActive: () => boolean
): () => void {
  const drivers = createHydrationQueue(isRuntimeEnvironmentActive())
  function applyLocalChange(apply: () => void): void {
    if (!isRuntimeEnvironmentActive()) {
      drivers.dispatch(apply)
    }
  }

  unsubs.push(
    window.api.runtime.onTerminalFitOverrideChanged((event) => {
      applyLocalChange(() => setFitOverride(event.ptyId, event.mode, event.cols, event.rows))
    })
  )
  unsubs.push(
    window.api.runtime.onTerminalDriverChanged((event) => {
      applyLocalChange(() => setDriverForPty(event.ptyId, event.driver))
    })
  )
  const unsubscribeLaunchDraftResolution = window.api.runtime.onNativeChatLaunchDraftResolved?.(
    (event) => {
      applyNativeChatLaunchDraftResolved(useAppStore.getState(), {
        type: 'nativeChatLaunchDraftResolved',
        ...event
      })
    }
  )
  if (unsubscribeLaunchDraftResolution) {
    unsubs.push(unsubscribeLaunchDraftResolution)
  }
  unsubs.push(
    window.api.runtime.onBrowserDriverChanged((event) => {
      applyLocalChange(() => setDriverForBrowserPage(event.browserPageId, event.driver))
    })
  )

  unsubs.push(registerBrowserRemoteViewerIpcBridge())

  // Paired clients render this runtime’s own workspaces even while a remote host has focus.
  const rows = createHydrationQueue()
  unsubs.push(
    window.api.runtime.onClientHostedBrowserRowsChanged((event) => {
      rows.dispatch(() => applyClientHostedBrowserRows(event))
    })
  )
  rows.hydrate(
    window.api.runtime.getClientHostedBrowserRows(),
    hydrateClientHostedBrowserRows,
    'Failed to hydrate client-hosted browser rows:'
  )

  if (!isRuntimeEnvironmentActive()) {
    drivers.hydrate(
      Promise.all([
        window.api.runtime.getTerminalFitOverrides(),
        window.api.runtime.getTerminalDrivers(),
        window.api.runtime.getBrowserDrivers()
      ]),
      ([overrides, terminalDrivers, browserDrivers]) => {
        hydrateOverrides(overrides)
        hydrateDrivers(terminalDrivers)
        hydrateBrowserDrivers(browserDrivers)
      },
      'Failed to hydrate mobile terminal state:'
    )
  }

  return () => {
    drivers.dispose()
    rows.dispose()
  }
}
