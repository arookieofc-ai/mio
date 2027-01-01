import {
  DEFAULT_PRODUCER_QUEUE_MAX_BYTES,
  DispatcherWriterAdmission,
  type DispatcherWriterEntry
} from './dispatcher-writer-admission'
import { DispatcherWriterDrainArm } from './dispatcher-writer-drain-arm'
import {
  DispatcherWriterSink,
  type RelayClientSinkOptions,
  type RelayClientWrite,
  type SinkWriteSettlement
} from './dispatcher-writer-sink'

export class DispatcherClientWriter {
  private readonly admission: DispatcherWriterAdmission
  private readonly sink: DispatcherWriterSink
  private readonly inFlight = new Set<DispatcherWriterEntry>()
  private readonly capacityListeners = new Set<() => void>()
  private readonly drain = new DispatcherWriterDrainArm()
  private saturated = false
  private livenessBypassOutstanding = false
  private pumping = false
  private closed = false

  constructor(
    write: RelayClientWrite,
    sinkOptions: RelayClientSinkOptions,
    private readonly onClosed: (error: Error) => void
  ) {
    this.admission = new DispatcherWriterAdmission(DEFAULT_PRODUCER_QUEUE_MAX_BYTES)
    this.sink = new DispatcherWriterSink(write, sinkOptions)
  }

  get retainedNotificationBytes(): number {
    return this.admission.retainedNotificationBytes
  }

  get producerFrameCapacity(): number {
    return this.sink.producerFrameCapacity
  }

  onCapacity(listener: () => void): () => void {
    this.capacityListeners.add(listener)
    return () => this.capacityListeners.delete(listener)
  }

  enqueue(
    lane: 'liveness' | 'control' | 'legacy-response' | 'ordinary',
    encode: () => Buffer,
    estimatedBytes: number,
    onSettled: (result: SinkWriteSettlement) => void = () => {},
    overflowIsNonFatal = false
  ): boolean {
    if (this.closed) {
      return false
    }
    const entry: DispatcherWriterEntry = {
      lane,
      encode,
      estimatedBytes,
      onSettled,
      settled: false,
      overflowIsNonFatal
    }
    const admission = this.admission.admit(entry, this.producerFrameCapacity)
    if (!admission.accepted) {
      if (admission.error) {
        entry.onSettled({ ok: false, error: admission.error })
        this.close(admission.error)
      } else if (lane === 'liveness') {
        entry.onSettled({ ok: true })
      }
      return false
    }
    if (admission.replaced) {
      admission.replaced.settled = true
      admission.replaced.onSettled({ ok: true })
    }
    this.pump()
    return true
  }

  close(error = new Error('Relay writer closed')): void {
    if (this.closed) {
      return
    }
    this.closed = true
    this.saturated = false
    this.drain.disarm()
    for (const entry of this.admission.takeQueued()) {
      this.releaseEntry(entry, { ok: false, error })
    }
    for (const entry of Array.from(this.inFlight)) {
      this.releaseEntry(entry, { ok: false, error })
    }
    this.capacityListeners.clear()
    this.onClosed(error)
  }

  private pump(): void {
    if (this.pumping || this.closed) {
      return
    }
    this.pumping = true
    try {
      while (!this.closed) {
        const entry = this.selectNext()
        if (!entry) {
          break
        }
        this.writeEntry(entry)
        if (this.saturated && entry.lane !== 'liveness') {
          break
        }
      }
    } finally {
      this.pumping = false
    }
  }

  private selectNext(): DispatcherWriterEntry | undefined {
    if (this.saturated) {
      if (this.livenessBypassOutstanding) {
        return undefined
      }
      const bypass = this.admission.shift('liveness')
      if (bypass) {
        this.livenessBypassOutstanding = true
      }
      return bypass
    }
    const liveness = this.admission.shift('liveness')
    if (liveness) {
      return liveness
    }
    for (const lane of ['control', 'legacy-response', 'ordinary'] as const) {
      const entry = this.admission.peek(lane)
      if (
        entry &&
        this.canWrite(
          entry,
          lane === 'ordinary' ? this.producerFrameCapacity : this.sink.highWaterMark
        )
      ) {
        return this.admission.shift(lane)
      }
    }
    return undefined
  }

  // Why: a zero-length writable always takes one frame, else a single oversized frame could never drain.
  private canWrite(entry: DispatcherWriterEntry, capacity: number): boolean {
    if (!Number.isFinite(this.sink.highWaterMark)) {
      return true
    }
    const writableLength = this.sink.writableLength
    return writableLength + entry.estimatedBytes <= capacity || writableLength === 0
  }

  private writeEntry(entry: DispatcherWriterEntry): void {
    this.inFlight.add(entry)
    let callbackResult: SinkWriteSettlement | undefined
    let writeReturned = false
    const onWriteSettled = (result: SinkWriteSettlement): void => {
      if (!writeReturned) {
        callbackResult = result
        return
      }
      this.handleWriteSettlement(entry, result)
    }
    try {
      const accepted = this.sink.write(entry.encode(), onWriteSettled)
      writeReturned = true
      if (accepted === false) {
        this.saturated = true
        this.armDrain()
      }
      if (callbackResult) {
        this.handleWriteSettlement(entry, callbackResult)
      }
    } catch (error) {
      writeReturned = true
      this.handleWriteSettlement(entry, {
        ok: false,
        error: error instanceof Error ? error : new Error(String(error))
      })
    }
  }

  private handleWriteSettlement(entry: DispatcherWriterEntry, result: SinkWriteSettlement): void {
    if (!result.ok) {
      this.releaseEntry(entry, result)
      this.close(result.error)
      return
    }
    this.releaseEntry(entry, result)
    if (entry.lane === 'liveness') {
      this.livenessBypassOutstanding = false
    }
    this.notifyCapacity()
    this.pump()
  }

  private armDrain(): void {
    try {
      this.drain.arm(
        (onDrain) => this.sink.registerDrain(onDrain),
        () => this.handleDrain()
      )
    } catch (error) {
      this.close(error instanceof Error ? error : new Error(String(error)))
    }
  }

  private handleDrain(): void {
    if (this.closed || !this.drain.isArmed) {
      return
    }
    this.drain.disarm()
    this.saturated = false
    this.livenessBypassOutstanding = false
    this.notifyCapacity()
    this.pump()
  }

  private releaseEntry(entry: DispatcherWriterEntry, result: SinkWriteSettlement): void {
    if (entry.settled) {
      return
    }
    entry.settled = true
    this.inFlight.delete(entry)
    this.admission.release(entry)
    entry.onSettled(result)
  }

  private notifyCapacity(): void {
    for (const listener of this.capacityListeners) {
      listener()
    }
  }
}
