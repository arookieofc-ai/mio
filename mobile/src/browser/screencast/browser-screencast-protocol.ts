import {
  decodeBrowserScreencastPacket,
  type BrowserScreencastFrame as SocketBrowserScreencastFrame
} from '../../../../src/shared/browser/screencast/browser-screencast-protocol'

export {
  BrowserScreencastOpcode,
  METADATA_KEYS,
  type BrowserScreencastFormat,
  type BrowserScreencastFrameMetadata
} from '../../../../src/shared/browser/screencast/browser-screencast-protocol'

export type BrowserScreencastFrame = SocketBrowserScreencastFrame & {
  // Preserve bridge-provided base64 for data URIs without re-encoding.
  b64?: string
}

function readMetadata(bytes: Uint8Array): unknown {
  try {
    return JSON.parse(new TextDecoder().decode(bytes))
  } catch {
    return null
  }
}

export function decodeBrowserScreencastFrame(bytes: Uint8Array): BrowserScreencastFrame | null {
  return decodeBrowserScreencastPacket(bytes, readMetadata)
}
