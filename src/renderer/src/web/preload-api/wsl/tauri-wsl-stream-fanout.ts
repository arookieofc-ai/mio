import { subscribeTauriWslRuntimeStream } from './tauri-wsl-runtime-stream'

export function createWslStreamFanout<E extends { type: string }>(
  method: string,
  parse: (value: unknown) => E | null
) {
  const listeners = new Set<{ onEvent: (event: E) => void; onDisconnect?: () => void }>()
  let stop: (() => void) | undefined

  return {
    subscribe<K extends E['type']>(
      type: K,
      callback: (event: Extract<E, { type: K }>) => void,
      onDisconnect?: () => void
    ): () => void {
      const matches = (event: E): event is Extract<E, { type: K }> => event.type === type
      const listener = {
        onDisconnect,
        onEvent: (event: E) => {
          if (matches(event)) {
            callback(event)
          }
        }
      }
      listeners.add(listener)
      stop ??= subscribeTauriWslRuntimeStream({
        method,
        parse,
        onEvent: (event) => {
          for (const subscriber of listeners) {
            subscriber.onEvent(event)
          }
        },
        onDisconnect: () => {
          for (const subscriber of listeners) {
            subscriber.onDisconnect?.()
          }
        }
      })
      return () => {
        listeners.delete(listener)
        if (!listeners.size) {
          stop?.()
          stop = undefined
        }
      }
    }
  }
}
