import type { Readable } from 'node:stream'
import type { RelayedProviderAckOptions } from './relayed-provider-ack-cursor'

export type RelayedProviderOutputOptions = RelayedProviderAckOptions & {
  stdout: Readable
  /** Holds output until `release()`, except the lines this lets through (answers to new requests). */
  passWhileHeld?: (line: string) => boolean
  /** Held output past its cap was let go through `through`: what follows may continue cut items. */
  onHeldCut?: (through: number) => void
}
