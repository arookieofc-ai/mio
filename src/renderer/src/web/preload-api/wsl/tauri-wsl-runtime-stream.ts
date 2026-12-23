import type { RuntimeEnvironmentSubscriptionHandle } from '../../../../../shared/desktop-api/api/runtime/runtime-api'
import { isRecord } from '../../../../../shared/validation/is-record'
import { isTauriLocalRuntimeEnvironmentId } from '../../tauri-runtime-startup'
import {
  getClientForEnvironment,
  isActivePairing,
  requireActiveEnvironmentOrNull
} from '../../runtime/client/web-runtime-session'

const RESUBSCRIBE_DELAY_MS = 2_000

type WslStreamEvent = { type: string }

export type TauriWslRuntimeStreamOptions = {
  method: string
  parse: (value: unknown) => WslStreamEvent | null
  onEvent: (event: WslStreamEvent) => void
}

export function hasWslHostsStreamEvent(value: unknown): value is WslStreamEvent {
  return isRecord(value) && typeof value.type === 'string'
}

export function subscribeTauriWslRuntimeStream(options: TauriWslRuntimeStreamOptions): () => void {
  let active = true
  let current: { handle?: RuntimeEnvironmentSubscriptionHandle } | null = null
  let retryTimer: ReturnType<typeof setTimeout> | null = null
  let starting = false

  const clearRetry = (): void => {
    if (retryTimer !== null) {
      clearTimeout(retryTimer)
      retryTimer = null
    }
  }

  const schedule = (): void => {
    if (!active || retryTimer !== null) {
      return
    }
    retryTimer = setTimeout(() => {
      retryTimer = null
      void connect()
    }, RESUBSCRIBE_DELAY_MS)
  }

  const drop = (): void => {
    const previous = current
    current = null
    previous?.handle?.unsubscribe()
  }

  const connect = async (): Promise<void> => {
    if (!active || current !== null || starting) {
      return
    }
    const environment = requireActiveEnvironmentOrNull()
    if (!environment || !isTauriLocalRuntimeEnvironmentId(environment.id)) {
      schedule()
      return
    }
    const attempt: { handle?: RuntimeEnvironmentSubscriptionHandle } = {}
    current = attempt
    starting = true
    let handle: RuntimeEnvironmentSubscriptionHandle
    try {
      handle = await getClientForEnvironment(environment).subscribe(
        options.method,
        null,
        {
          onResponse: (response) => {
            if (!active || current !== attempt) {
              return
            }
            if (!isActivePairing(environment)) {
              drop()
              schedule()
              return
            }
            if (!response.ok) {
              return
            }
            const event = options.parse(response.result)
            if (event) {
              options.onEvent(event)
            }
          },
          onError: () => {
            if (current === attempt) {
              drop()
            }
            schedule()
          },
          onClose: () => {
            if (current === attempt) {
              drop()
            }
            schedule()
          }
        },
        options.method === 'wslMove.subscribe'
          ? { buildUnsubscribe: () => ({ method: 'wslMove.unsubscribe', params: null }) }
          : undefined
      )
    } catch {
      if (current === attempt) {
        current = null
      }
      schedule()
      return
    } finally {
      starting = false
    }
    if (!active || current !== attempt) {
      handle.unsubscribe()
      return
    }
    attempt.handle = handle
  }

  void connect()
  return () => {
    active = false
    clearRetry()
    drop()
  }
}
