import { describe, expect, it } from 'vitest'
import { accountDaemonStreamEntry } from './daemon-stream-entry-accounting'
import { createPendingStreamDataBatch } from './daemon-stream-data-batch'
import {
  appendDaemonStreamData,
  flushDaemonStreamSession,
  takeDaemonStreamDataSlice
} from './daemon-stream-data-entry'
import { streamFramesFor } from '../framing/daemon-stream-data-split'

describe('daemon stream data entries', () => {
  it('preserves adjacent data metadata, control boundaries, output, and queue accounting', () => {
    const batch = createPendingStreamDataBatch()
    appendDaemonStreamData(batch, 'session', 'ab', { rawLength: 3, seq: 10 })
    appendDaemonStreamData(batch, 'session', 'cd', { rawLength: 5, seq: 12 })
    batch.queue.push(
      accountDaemonStreamEntry(batch, {
        sessionId: 'session',
        data: '',
        control: {
          type: 'event',
          event: 'sessionBackgroundMarker',
          sessionId: 'session',
          payload: { background: false }
        }
      })
    )
    appendDaemonStreamData(batch, 'session', 'ef', { seq: 14 })
    appendDaemonStreamData(batch, 'session', 'T', {
      rawLength: 4,
      transformed: true,
      seq: 15
    })
    appendDaemonStreamData(batch, 'session', 'g', { seq: 16 })

    expect(batch.queue).toHaveLength(5)
    expect(batch.queuedChars).toBe(8)
    expect(batch.queuedCharsBySession.get('session')).toBe(8)
    expect(batch.queue[0].sequenceChars).toBe(8)

    const first = takeDaemonStreamDataSlice(batch, batch.queue[0])
    expect(first).toEqual({ data: 'abcd', sequenceChars: 4, complete: true })
    expect(batch.queuedChars).toBe(4)
    batch.queue.shift()

    const lines: string[] = []
    flushDaemonStreamSession(
      batch,
      'session',
      16 * 1024 * 1024,
      streamFramesFor('ndjson'),
      (line) => lines.push(String(line))
    )

    expect(lines.map((line) => JSON.parse(line))).toEqual([
      {
        type: 'event',
        event: 'sessionBackgroundMarker',
        sessionId: 'session',
        payload: { background: false }
      },
      {
        type: 'event',
        event: 'data',
        sessionId: 'session',
        payload: { data: 'ef', seq: 14, rawLength: 2, sequenceChars: 2 }
      },
      {
        type: 'event',
        event: 'data',
        sessionId: 'session',
        payload: { data: 'T', seq: 15, rawLength: 4, sequenceChars: 4, transformed: true }
      },
      {
        type: 'event',
        event: 'data',
        sessionId: 'session',
        payload: { data: 'g', seq: 16, rawLength: 1, sequenceChars: 1 }
      }
    ])
    expect(batch.queue).toEqual([])
    expect(batch.queuedChars).toBe(0)
    expect(batch.queuedCharsBySession.has('session')).toBe(false)
  })
})
