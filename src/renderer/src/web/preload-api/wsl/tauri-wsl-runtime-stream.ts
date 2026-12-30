import type { RuntimeEnvironmentSubscriptionHandle } from '../../../../../shared/desktop-api/api/runtime/runtime-api'
import { isTauriLocalRuntimeEnvironmentId } from '../../tauri-runtime-startup'
import {
  getClientForEnvironment,
  isActivePairing,
  requireActiveEnvironmentOrNull
} from '../../runtime/client/web-runtime-session'
import { WSL_MOVE_SUBSCRIBE_METHOD } from './tauri-wsl-wire-types'

const RESUBSCRIBE_DELAY_MS = 2_000
const MAX_RETRY_DELAY_MS = 30_000

type Attempt = { controller: AbortController; handle?: RuntimeEnvironmentSubscriptionHandle }

// Only the latest subscription on the window's shared socket may send the teardown.
let moveOwner: Attempt | undefined

export function subscribeTauriWslRuntimeStream<Event>(options: {
  method: string
  parse: (value: unknown) => Event | null
  onEvent: (event: Event) => void
  onDisconnect: () => void
}): () => void {
  let active = true
  let current: Attempt | undefined
  let retryTimer: ReturnType<typeof setTimeout> | undefined
  let retryDelay = RESUBSCRIBE_DELAY_MS

  function schedule(): void {
    if (!active || retryTimer !== undefined) {
      return
    }
    retryTimer = setTimeout(() => {
      retryTimer = undefined
      void connect()
    }, retryDelay)
    retryDelay = Math.min(retryDelay * 2, MAX_RETRY_DELAY_MS)
  }

  function drop(attempt: Attempt): void {
    if (current !== attempt) {
      return
    }
    current = undefined
    if (attempt.handle) {
      attempt.handle.unsubscribe()
    } else {
      attempt.controller.abort()
    }
    if (active) {
      options.onDisconnect()
      schedule()
    }
  }

  async function connect(): Promise<void> {
    if (!active || current) {
      return
    }
    const environment = requireActiveEnvironmentOrNull()
    if (!environment || !isTauriLocalRuntimeEnvironmentId(environment.id)) {
      schedule()
      return
    }
    const attempt: Attempt = { controller: new AbortController() }
    current = attempt
    const disconnect = () => drop(attempt)
    try {
      const handle = await getClientForEnvironment(environment).subscribe(
        options.method,
        null,
        {
          onResponse: (response) => {
            if (current !== attempt) {
              return
            }
            if (!isActivePairing(environment) || !response.ok) {
              disconnect()
              return
            }
            const event = options.parse(response.result)
            if (event !== null) {
              retryDelay = RESUBSCRIBE_DELAY_MS
              options.onEvent(event)
            }
          },
          onError: disconnect,
          onClose: disconnect
        },
        {
          signal: attempt.controller.signal,
          beforeSend: () => {
            if (options.method === WSL_MOVE_SUBSCRIBE_METHOD) {
              moveOwner = attempt
            }
          },
          buildUnsubscribe: () => {
            if (moveOwner !== attempt) {
              return null
            }
            moveOwner = undefined
            return { method: 'wslMove.unsubscribe', params: null }
          }
        }
      )
      if (current !== attempt) {
        handle.unsubscribe()
        return
      }
      attempt.handle = handle
    } catch {
      disconnect()
    }
  }

  void connect()
  return () => {
    active = false
    clearTimeout(retryTimer)
    if (current) {
      drop(current)
    }
  }
}
