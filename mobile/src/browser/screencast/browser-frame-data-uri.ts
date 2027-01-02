import type { BrowserScreencastFrame } from './browser-screencast-protocol'
import { encodeBase64Bytes } from '../../transport/encryption/base64-byte-codec'

/** Native: the socket handed the page bytes, so the data URI's base64 is encoded here. */
export function createBrowserFrameDataUri(frame: BrowserScreencastFrame): string {
  return `data:image/${frame.format};base64,${encodeBase64Bytes(frame.image)}`
}
