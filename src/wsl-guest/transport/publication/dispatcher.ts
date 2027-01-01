import { HEADER_LENGTH } from '../../../shared/remote-runtime/relay/relay-frame-decoder'
import type { DecodedFrame } from '../../../shared/remote-runtime/relay/relay-frame-decoder-contract'
import { RelayDispatcherRpcRouting } from '../connection/dispatcher-rpc-routing'
import { DispatcherClientWriter } from '../writer/dispatcher-client-writer'
import { DISPATCHER_CONTROL_QUEUE_MAX_BYTES } from '../writer/dispatcher-writer-admission'
import type { RelayClientSinkOptions, RelayClientWrite } from '../writer/dispatcher-writer-sink'
import { FrameDecoder } from '../wire/relay-frame-decoder'
import {
  KEEPALIVE_SEND_MS,
  MessageType,
  encodeKeepAliveFrame,
  encodePreparedJsonRpcFrame,
  parseJsonRpcMessage,
  prepareJsonRpcPayload,
  type JsonRpcNotification,
  type JsonRpcRequest,
  type JsonRpcResponse,
  type PreparedJsonRpcPayload
} from '../wire/protocol'

const NOTIFICATION_LOW_WATER_BYTES = 1024 * 1024

// Each WSL hook relay serves one stdio connection. Reattach starts a new guest.
export class RelayDispatcher extends RelayDispatcherRpcRouting {
  private readonly decoder = new FrameDecoder(
    (frame) => this.handleFrame(frame),
    (error) => this.close(error)
  )
  private readonly writer: DispatcherClientWriter
  private readonly keepaliveTimer: ReturnType<typeof setInterval>
  private nextOutgoingSeq = 1
  private highestReceivedSeq = 0
  private readonly loggedDrops = new Set<string>()
  private readonly capacityListeners = new Set<() => void>()
  private readonly disposeListeners = new Set<() => void>()

  constructor(write: RelayClientWrite, sinkOptions: RelayClientSinkOptions) {
    super()
    this.writer = new DispatcherClientWriter(write, sinkOptions, (error) => this.close(error))
    this.writer.onCapacity(() => this.notifyCapacity())
    this.keepaliveTimer = setInterval(() => {
      if (this.connected) {
        this.writer.enqueue(
          'liveness',
          () => encodeKeepAliveFrame(this.nextOutgoingSeq++, this.highestReceivedSeq),
          HEADER_LENGTH
        )
      }
    }, KEEPALIVE_SEND_MS)
    this.keepaliveTimer.unref()
  }

  get connected(): boolean {
    return !this.disposed && !this.closed
  }

  onDisposed(listener: () => void): void {
    this.disposeListeners.add(listener)
  }

  onProducerCapacity(listener: () => void): void {
    this.capacityListeners.add(listener)
  }

  dispose(): void {
    if (this.disposed) {
      return
    }
    this.disposed = true
    clearInterval(this.keepaliveTimer)
    this.disposeRequests()
    this.closed = true
    this.writer.close(new Error('Relay dispatcher disposed'))
    this.notifyCapacity()
    this.capacityListeners.clear()
    for (const listener of this.disposeListeners) {
      listener()
    }
    this.disposeListeners.clear()
  }

  private close(error: Error): void {
    if (this.closed) {
      return
    }
    this.closed = true
    this.abortRequests()
    this.writer.close(error)
    this.notifyCapacity()
    process.stderr.write(`[relay] Client write closed: ${error.message}\n`)
  }

  feed(data: Buffer): void {
    if (this.disposed) {
      return
    }
    try {
      this.decoder.feed(data)
    } catch (err) {
      process.stderr.write(
        `[relay] Protocol error: ${err instanceof Error ? err.message : String(err)}\n`
      )
    }
  }

  private handleFrame(frame: DecodedFrame): void {
    this.highestReceivedSeq = Math.max(this.highestReceivedSeq, frame.id)
    if (frame.type !== MessageType.Regular) {
      return
    }
    try {
      this.handleMessage(parseJsonRpcMessage(frame.payload))
    } catch (err) {
      process.stderr.write(
        `[relay] Parse error: ${err instanceof Error ? err.message : String(err)}\n`
      )
    }
  }

  writePrimaryBytes(data: Buffer): boolean {
    return this.connected && this.writer.enqueue('control', () => data, data.length)
  }

  private encode(payload: PreparedJsonRpcPayload): Buffer {
    return encodePreparedJsonRpcFrame(payload, this.nextOutgoingSeq++, this.highestReceivedSeq)
  }

  protected sendRpc(msg: JsonRpcRequest | JsonRpcResponse, onSettled?: () => void): boolean {
    const payload = prepareJsonRpcPayload(msg)
    const bytes = HEADER_LENGTH + payload.byteLength
    const lane =
      !('method' in msg) && bytes > DISPATCHER_CONTROL_QUEUE_MAX_BYTES
        ? 'legacy-response'
        : 'control'
    return (
      this.connected &&
      this.writer.enqueue(lane, () => this.encode(payload), bytes, onSettled, true)
    )
  }

  fitsNotification(msg: JsonRpcNotification): boolean {
    return (
      HEADER_LENGTH + prepareJsonRpcPayload(msg).byteLength <= this.writer.producerFrameCapacity
    )
  }

  publishNotification(
    msg: JsonRpcNotification,
    logDrop = true
  ): 'sent' | 'queue-full' | 'over-capacity' {
    if (!this.connected) {
      return 'queue-full'
    }
    const payload = prepareJsonRpcPayload(msg)
    const bytes = HEADER_LENGTH + payload.byteLength
    if (
      this.writer.enqueue(
        'ordinary',
        () => this.encode(payload),
        bytes,
        () => this.notifyCapacity()
      )
    ) {
      return 'sent'
    }
    const capacity = this.writer.producerFrameCapacity
    const reason = bytes > capacity ? 'over-capacity' : 'queue-full'
    const key = `${msg.method}:${reason}`
    if (logDrop && !this.loggedDrops.has(key)) {
      this.loggedDrops.add(key)
      process.stderr.write(
        reason === 'over-capacity'
          ? `[relay] Dropped ${msg.method} (${bytes}B > producer frame capacity ${capacity}B)\n`
          : `[relay] Dropped ${msg.method} (${bytes}B, producer queue full; frame capacity ${capacity}B)\n`
      )
    }
    return reason
  }

  private notifyCapacity(): void {
    if (this.connected && this.writer.retainedNotificationBytes > NOTIFICATION_LOW_WATER_BYTES) {
      return
    }
    for (const listener of this.capacityListeners) {
      listener()
    }
  }
}
