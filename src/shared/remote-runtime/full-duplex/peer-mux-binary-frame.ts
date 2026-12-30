// 6-byte binary multiplex header: [0x4d ('M'), 0x01 (v1), uint32 LE channelId, ...payload].
// Leading byte 0x4d never collides with terminal stream magic (0x74 't') or compressed v2 frames (0x01).
const PEER_MUX_BINARY_MAGIC = 0x4d
const PEER_MUX_BINARY_VERSION = 1
export const PEER_MUX_BINARY_HEADER_BYTES = 6
export const MAX_PEER_MUX_CHANNEL_ID = 0xffff_ffff

export type PeerMuxBinaryFrame = {
  channelId: number
  payload: Uint8Array
}

export function isPeerMuxBinaryFrame(bytes: Uint8Array): boolean {
  return (
    bytes.byteLength >= PEER_MUX_BINARY_HEADER_BYTES &&
    bytes[0] === PEER_MUX_BINARY_MAGIC &&
    bytes[1] === PEER_MUX_BINARY_VERSION
  )
}

export function encodePeerMuxBinaryFrame(
  channelId: number,
  payload: Uint8Array
): Uint8Array<ArrayBuffer> {
  if (!Number.isInteger(channelId) || channelId < 1 || channelId > MAX_PEER_MUX_CHANNEL_ID) {
    throw new RangeError(`Invalid peer mux channel id: ${channelId}`)
  }
  const out = new Uint8Array(PEER_MUX_BINARY_HEADER_BYTES + payload.byteLength)
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength)
  view.setUint8(0, PEER_MUX_BINARY_MAGIC)
  view.setUint8(1, PEER_MUX_BINARY_VERSION)
  view.setUint32(2, channelId, true)
  out.set(payload, PEER_MUX_BINARY_HEADER_BYTES)
  return out
}

export function decodePeerMuxBinaryFrame(bytes: Uint8Array): PeerMuxBinaryFrame | null {
  if (!isPeerMuxBinaryFrame(bytes)) {
    return null
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const channelId = view.getUint32(2, true)
  if (channelId === 0) {
    return null
  }
  return {
    channelId,
    payload: bytes.subarray(PEER_MUX_BINARY_HEADER_BYTES)
  }
}
