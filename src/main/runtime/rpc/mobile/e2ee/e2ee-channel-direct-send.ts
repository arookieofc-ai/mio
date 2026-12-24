import type { WebSocket } from 'ws'
import { encrypt } from '../../../../../shared/remote-runtime/e2ee/node/e2ee-crypto'
import type * as RpcBinary from '../../transports/rpc-binary-sender'
import type { MobileE2EEDesktopOutboundOwner } from './mobile-e2ee-desktop-outbound-owner'
import type { DesktopMobileE2EEV2Session } from './mobile-e2ee-v2-desktop-session'
import type { MobileE2EEOutboundBudgetClose } from './mobile-e2ee-outbound-admission'
import { createLegacyReplySenders } from './mobile-e2ee-legacy-reply-senders'

export type DirectSendContext = {
  ready: boolean
  ws: WebSocket
  v2Session: DesktopMobileE2EEV2Session | null
  sharedKey: Uint8Array | null
  outbound: MobileE2EEDesktopOutboundOwner
  onOversize: (close: MobileE2EEOutboundBudgetClose) => void
}

export function createDirectChannelSenders(
  getContext: (allowPreReady: boolean) => DirectSendContext
) {
  return {
    sendControl: (message: unknown): void => sendDirectChannelControl(getContext(true), message),
    sendText: (plaintext: string, method = 'peer.reverse'): boolean =>
      sendDirectChannelText(getContext(false), plaintext, method),
    sendBinary: (
      bytes: Uint8Array<ArrayBufferLike>,
      method = 'peer.reverse.binary',
      options?: RpcBinary.RpcBinarySendOptions
    ): RpcBinary.RpcBinarySendResult =>
      sendDirectChannelBinary(getContext(false), bytes, method, options)
  }
}

export function sendDirectChannelControl(ctx: DirectSendContext, message: unknown): void {
  const plaintext = JSON.stringify(message)
  if (ctx.v2Session) {
    if (ctx.ws.readyState === ctx.ws.OPEN) {
      ctx.outbound.enqueueV2({ kind: 'text', plaintext }, ctx.v2Session, 'control')
    }
  } else if (ctx.ws.readyState === ctx.ws.OPEN && ctx.sharedKey) {
    ctx.outbound.sendLegacyFrame(encrypt(plaintext, ctx.sharedKey))
  }
}

export function sendDirectChannelText(
  ctx: DirectSendContext,
  plaintext: string,
  method: string
): boolean {
  if (!ctx.ready || ctx.ws.readyState !== ctx.ws.OPEN) {
    return false
  }
  if (ctx.v2Session) {
    return ctx.outbound.enqueueV2({ kind: 'text', plaintext }, ctx.v2Session, method) !== false
  }
  if (!ctx.sharedKey) {
    return false
  }
  ctx.outbound.sendLegacyFrame(encrypt(plaintext, ctx.sharedKey))
  return true
}

export function sendDirectChannelBinary(
  ctx: DirectSendContext,
  bytes: Uint8Array<ArrayBufferLike>,
  method: string,
  options?: RpcBinary.RpcBinarySendOptions
): RpcBinary.RpcBinarySendResult {
  if (!ctx.ready || ctx.ws.readyState !== ctx.ws.OPEN) {
    return false
  }
  if (ctx.v2Session) {
    return ctx.outbound.enqueueV2(
      { kind: 'binary', plaintext: bytes },
      ctx.v2Session,
      method,
      options
    )
  }
  if (!ctx.sharedKey) {
    return false
  }
  const reply = createLegacyReplySenders({
    ws: ctx.ws,
    outbound: ctx.outbound,
    request: '',
    getSharedKey: () => ctx.sharedKey,
    onOversize: ctx.onOversize
  })
  return reply.binary(bytes, options)
}
