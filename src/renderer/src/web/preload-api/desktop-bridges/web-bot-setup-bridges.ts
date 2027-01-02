import type { BotChangesApi } from '../../../../../shared/desktop-api/api/bot-changes-api'
import type { GoogleSetupApi } from '../../../../../shared/desktop-api/api/google-setup-api'
import type { SlackHandOffApi } from '../../../../../shared/desktop-api/api/slack-hand-off-api'
import type { BotChangeScope } from '../../../../../shared/bots/bot-change-scope'
import { BOT_SLACK_DESKTOP_ERRORS } from '../../../../../shared/connector-bot-slack-contract'
import type {
  GoogleSetupFileResult,
  GoogleSetupFoundKey
} from '../../../../../shared/google/google-setup-ipc-types'
import { translate } from '@/i18n/i18n'
import { invokePlugin, isTauriNativeHost } from '../../tauri-native-host'
import { callRuntimeResult } from '../../runtime/client/web-runtime-calls'
import { requireActiveEnvironmentOrNull } from '../../runtime/client/web-runtime-session'
import { subscribeRuntimeEnvironment } from '../../../runtime/rpc/environment-revisions/runtime-environment-pairing-refresh'

function readBotChangeScope(value: unknown): BotChangeScope | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return undefined
  }
  const scope: BotChangeScope = {}
  if ('botIds' in value && Array.isArray(value.botIds)) {
    scope.botIds = value.botIds.filter((id): id is string => typeof id === 'string')
  }
  if ('groupIds' in value && Array.isArray(value.groupIds)) {
    scope.groupIds = value.groupIds.filter((id): id is string => typeof id === 'string')
  }
  return scope
}

export function createWebGoogleSetupApi(): GoogleSetupApi {
  let watchAbort: AbortController | null = null

  return {
    pickClientFile: async (): Promise<GoogleSetupFileResult | null> => {
      if (!isTauriNativeHost() || !requireActiveEnvironmentOrNull()) {
        return {
          ok: false,
          message: translate(
            'auto.web.desktopBridges.googleClientFileUnavailable',
            'Picking a local Google client file is unavailable here.'
          )
        }
      }
      const defaultPath = await callRuntimeResult<string>('googleSetup.downloadsDir').catch(
        () => undefined
      )
      const picked = await invokePlugin<string | string[] | null>('dialog', 'open', {
        options: {
          title: translate(
            'auto.web.desktopBridges.selectGoogleClientFileTitle',
            'Select Google OAuth client file'
          ),
          ...(defaultPath ? { defaultPath } : {}),
          multiple: false,
          filters: [{ name: 'JSON', extensions: ['json'] }]
        }
      })
      const filePath = Array.isArray(picked) ? picked[0] : picked
      if (!filePath) {
        return null
      }
      return callRuntimeResult<GoogleSetupFileResult>('googleSetup.readClientFile', { filePath })
    },
    saveAppFile: async ({ text, name }): Promise<boolean> => {
      if (!isTauriNativeHost() || !requireActiveEnvironmentOrNull()) {
        return false
      }
      const downloadsDir = await callRuntimeResult<string>('googleSetup.downloadsDir').catch(
        () => undefined
      )
      const defaultPath = downloadsDir ? `${downloadsDir}/${name}` : name
      const picked = await invokePlugin<string | null>('dialog', 'save', {
        options: {
          title: translate(
            'auto.web.desktopBridges.saveGoogleAppFileTitle',
            'Save Google OAuth app file'
          ),
          defaultPath,
          filters: [{ name: 'JSON', extensions: ['json'] }]
        }
      })
      if (!picked) {
        return false
      }
      return callRuntimeResult<boolean>('googleSetup.saveAppFile', { filePath: picked, text })
    },
    watchDownloads: async (): Promise<GoogleSetupFileResult> => {
      watchAbort?.abort()
      const controller = new AbortController()
      watchAbort = controller
      const since = Date.now()
      const deadline = since + 10 * 60_000
      try {
        while (!controller.signal.aborted && Date.now() < deadline) {
          if (requireActiveEnvironmentOrNull()) {
            const found = await callRuntimeResult<GoogleSetupFoundKey | null>(
              'googleSetup.findDownloadedKey',
              { since }
            ).catch(() => null)
            if (found) {
              return { ok: true, text: found.text }
            }
          }
          await new Promise<void>((resolve) => {
            const timer = setTimeout(resolve, 1_500)
            controller.signal.addEventListener(
              'abort',
              () => {
                clearTimeout(timer)
                resolve()
              },
              { once: true }
            )
          })
        }
        return {
          ok: false,
          message: translate(
            'auto.web.desktopBridges.stoppedWatchingGoogleKey',
            'Stopped watching Downloads for a Google key file.'
          )
        }
      } finally {
        if (watchAbort === controller) {
          watchAbort = null
        }
      }
    },
    stopWatchingDownloads: async () => {
      watchAbort?.abort()
      watchAbort = null
    },
    findDownloadedKey: (args) =>
      requireActiveEnvironmentOrNull()
        ? callRuntimeResult<GoogleSetupFoundKey | null>(
            'googleSetup.findDownloadedKey',
            args
          ).catch(() => null)
        : Promise.resolve(null)
  }
}

export function createWebSlackHandOffApi(): SlackHandOffApi {
  return {
    redeem: async () => ({
      ok: false,
      error: BOT_SLACK_DESKTOP_ERRORS.failed
    })
  }
}

export function createWebBotChangesApi(): BotChangesApi {
  const listeners = new Set<(scope: BotChangeScope | undefined) => void>()
  let subscription: { unsubscribe: () => void } | null = null
  let subscribing = false

  const stopIfIdle = (): void => {
    if (listeners.size === 0 && subscription) {
      const current = subscription
      subscription = null
      current.unsubscribe()
    }
  }

  const ensureSubscription = (): void => {
    if (subscription || subscribing || listeners.size === 0 || !requireActiveEnvironmentOrNull()) {
      return
    }
    subscribing = true
    void subscribeRuntimeEnvironment(
      {
        selector: 'active',
        method: 'runtime.clientEvents.subscribe',
        params: {},
        timeoutMs: 15_000
      },
      {
        onResponse: (response) => {
          if (!response.ok || !response.result || typeof response.result !== 'object') {
            return
          }
          const result = response.result
          if ('type' in result && result.type === 'botsChanged') {
            const scope = 'scope' in result ? readBotChangeScope(result.scope) : undefined
            for (const listener of listeners) {
              listener(scope)
            }
          }
        },
        onClose: () => {
          subscription = null
          if (listeners.size > 0) {
            setTimeout(ensureSubscription, 1_000)
          }
        },
        onError: () => {
          subscription = null
        }
      }
    )
      .then((handle) => {
        if (listeners.size === 0) {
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
    onChanged: (callback) => {
      listeners.add(callback)
      ensureSubscription()
      return () => {
        listeners.delete(callback)
        stopIfIdle()
      }
    }
  }
}
