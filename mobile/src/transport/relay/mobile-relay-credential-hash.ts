import { sha256 } from '@noble/hashes/sha256'
import { encodeBase64Url } from '../encryption/mobile-session-id-encoding'

// Hash serialized bearer text, not decoded random bytes, to match the relay’s stored credential digest.
export function hashMobileRelayCredential(token: string): string {
  return encodeBase64Url(sha256(new TextEncoder().encode(token)))
}
