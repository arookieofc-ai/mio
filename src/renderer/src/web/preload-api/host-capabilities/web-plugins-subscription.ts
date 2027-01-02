import type { PluginChangeEvent } from '../../../../../shared/plugins/events/plugin-change-event'
import type { PluginStatusBarOverrides } from '../../../../../shared/plugins/contributions/plugin-status-bar-state'
import { subscribeRuntimeEnvironment } from '../../../runtime/rpc/environment-revisions/runtime-environment-pairing-refresh'
import { requireActiveEnvironmentOrNull } from '../../runtime/client/web-runtime-session'

function isPluginChangeEvent(value: unknown): value is PluginChangeEvent {
  return Boolean(
    value &&
    typeof value === 'object' &&
    'contentPacksChanged' in value &&
    typeof value.contentPacksChanged === 'boolean'
  )
}

function isStatusBarOverrides(value: unknown): value is PluginStatusBarOverrides {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

export function createWebPluginsSubscription() {
  const changeListeners = new Set<(event: PluginChangeEvent) => void>()
  const statusBarListeners = new Set<(overrides: PluginStatusBarOverrides) => void>()
  let subscription: { unsubscribe: () => void } | null = null
  let subscribing = false

  const hasListeners = (): boolean => changeListeners.size > 0 || statusBarListeners.size > 0

  const stopIfIdle = (): void => {
    if (!hasListeners() && subscription) {
      const current = subscription
      subscription = null
      current.unsubscribe()
    }
  }

  const ensure = (): void => {
    if (subscription || subscribing || !hasListeners() || !requireActiveEnvironmentOrNull()) {
      return
    }
    subscribing = true
    void subscribeRuntimeEnvironment(
      { selector: 'active', method: 'plugins.subscribe', params: null, timeoutMs: 15_000 },
      {
        onResponse: (response) => {
          if (!response.ok || !response.result || typeof response.result !== 'object') {
            return
          }
          const result = response.result
          if (
            'type' in result &&
            result.type === 'changed' &&
            'event' in result &&
            isPluginChangeEvent(result.event)
          ) {
            for (const listener of changeListeners) {
              listener(result.event)
            }
          } else if (
            'type' in result &&
            result.type === 'statusBar' &&
            'overrides' in result &&
            isStatusBarOverrides(result.overrides)
          ) {
            for (const listener of statusBarListeners) {
              listener(result.overrides)
            }
          }
        },
        onClose: () => {
          subscription = null
          if (hasListeners()) {
            setTimeout(ensure, 1_000)
          }
        },
        onError: () => {
          subscription = null
        }
      }
    )
      .then((handle) => {
        if (!hasListeners()) {
          handle.unsubscribe()
          return
        }
        subscription = handle
      })
      .catch(() => {})
      .finally(() => {
        subscribing = false
      })
  }

  return {
    addChangeListener: (listener: (event: PluginChangeEvent) => void): (() => void) => {
      changeListeners.add(listener)
      ensure()
      return () => {
        changeListeners.delete(listener)
        stopIfIdle()
      }
    },
    addStatusBarListener: (
      listener: (overrides: PluginStatusBarOverrides) => void
    ): (() => void) => {
      statusBarListeners.add(listener)
      ensure()
      return () => {
        statusBarListeners.delete(listener)
        stopIfIdle()
      }
    }
  }
}
