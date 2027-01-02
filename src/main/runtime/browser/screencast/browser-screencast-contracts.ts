import type { BrowserScreencastResult } from '../../../../shared/browser/runtime/runtime-browser-contracts'
import type { BrowserCommandTargetParams } from '../commands/browser-command-contracts'

export type BrowserScreencastParams = {
  format: 'jpeg' | 'png'
  quality?: number
  maxWidth?: number
  maxHeight?: number
  viewportWidth?: number
  viewportHeight?: number
  deviceScaleFactor?: number
  mobile?: boolean
  everyNthFrame?: number
  minFrameIntervalMs?: number
  // The viewer acks frames with browser.screencast.ack; `ready` echoes `frameAck: true`.
  frameAck?: 1
} & BrowserCommandTargetParams

type RuntimeScreencastSession = {
  stop: () => void
  done: Promise<void>
  updateViewport: (viewport: {
    viewportWidth?: number
    viewportHeight?: number
    deviceScaleFactor?: number
    mobile?: boolean
  }) => Promise<void>
}

export type BrowserScreencastStartResult = {
  subscriptionId: string
  ready: Extract<BrowserScreencastResult, { type: 'ready' }>
  // Shared-page budget ownership must not leak through subscriber handles.
  session: RuntimeScreencastSession
  // Replay the joining snapshot once the caller's pre-ready gate opens.
  flushPendingFrame: () => void
}
