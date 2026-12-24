import { describe, expect, it } from 'vitest'
import {
  decodePeerMuxBinaryFrame,
  encodePeerMuxBinaryFrame,
  isPeerMuxBinaryFrame,
  MAX_PEER_MUX_CHANNEL_ID,
  PEER_MUX_BINARY_HEADER_BYTES
} from './peer-mux-binary-frame'
import {
  encodeTerminalStreamFrame,
  TerminalStreamOpcode
} from '../../terminal/stream/terminal-stream-protocol'

describe('peer-mux-binary-frame', () => {
  it('round-trips channel ids and binary payloads at boundary values', () => {
    const cases = [
      { channelId: 1, payload: new Uint8Array([]) },
      { channelId: 42, payload: new Uint8Array([0x01, 0x02, 0x74, 0xff]) },
      { channelId: MAX_PEER_MUX_CHANNEL_ID, payload: new TextEncoder().encode('hello-duplex') }
    ]
    for (const testCase of cases) {
      const encoded = encodePeerMuxBinaryFrame(testCase.channelId, testCase.payload)
      expect(encoded.byteLength).toBe(PEER_MUX_BINARY_HEADER_BYTES + testCase.payload.byteLength)
      expect(isPeerMuxBinaryFrame(encoded)).toBe(true)
      const decoded = decodePeerMuxBinaryFrame(encoded)
      expect(decoded).not.toBeNull()
      expect(decoded!.channelId).toBe(testCase.channelId)
      expect(Array.from(decoded!.payload)).toEqual(Array.from(testCase.payload))
    }
  })

  it('rejects non-mux terminal frames, truncated buffers, wrong version, and channel 0', () => {
    const terminalFrame = encodeTerminalStreamFrame({
      opcode: TerminalStreamOpcode.Output,
      streamId: 7,
      seq: 1,
      payload: new Uint8Array([65, 66])
    })
    expect(isPeerMuxBinaryFrame(terminalFrame)).toBe(false)
    expect(decodePeerMuxBinaryFrame(terminalFrame)).toBeNull()

    expect(decodePeerMuxBinaryFrame(new Uint8Array([0x4d, 0x01, 0, 0, 0]))).toBeNull()
    expect(decodePeerMuxBinaryFrame(new Uint8Array([0x4d, 0x02, 1, 0, 0, 0]))).toBeNull()
    expect(decodePeerMuxBinaryFrame(new Uint8Array([0x4d, 0x01, 0, 0, 0, 0]))).toBeNull()

    expect(() => encodePeerMuxBinaryFrame(0, new Uint8Array())).toThrow(RangeError)
    expect(() => encodePeerMuxBinaryFrame(-1, new Uint8Array())).toThrow(RangeError)
    expect(() => encodePeerMuxBinaryFrame(MAX_PEER_MUX_CHANNEL_ID + 1, new Uint8Array())).toThrow(
      RangeError
    )
  })
})
