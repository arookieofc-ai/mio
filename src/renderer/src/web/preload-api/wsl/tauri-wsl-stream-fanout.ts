import { subscribeTauriWslRuntimeStream } from './tauri-wsl-runtime-stream'

/**
 * One resubscribing RPC stream fans out to per-type listeners. The stream
 * starts with the first listener and stops (server side too) when the last
 * one leaves; a later subscriber reconnects it.
 */
export function createWslStreamFanout<E extends { type: string }>(
  method: string,
  parse: (value: unknown) => E | null
): {
  subscribe: <K extends E['type']>(
    type: K,
    callback: (event: Extract<E, { type: K }>) => void
  ) => () => void
} {
  const listeners = new Set<{ type: string; callback: (event: E) => void }>()
  let stop: (() => void) | null = null
  return {
    subscribe(type, callback) {
      const listener = { type, callback: callback as (event: E) => void }
      listeners.add(listener)
      if (!stop) {
        stop = subscribeTauriWslRuntimeStream({
          method,
          parse,
          onEvent: (event) => {
            // Set iteration tolerates a listener unsubscribing mid-dispatch.
            for (const l of listeners) {
              if (l.type === event.type) {
                l.callback(event as E)
              }
            }
          }
        })
      }
      return () => {
        listeners.delete(listener)
        if (!listeners.size && stop) {
          stop()
          stop = null
        }
      }
    }
  }
}
