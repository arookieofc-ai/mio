import { sha256 } from '@noble/hashes/sha256'
import { encodeBase64Url } from './mobile-session-id-encoding'

function decodeBase64(value: string): Uint8Array | null {
  try {
    const binary = atob(value)
    const bytes = new Uint8Array(binary.length)
    for (let index = 0; index < binary.length; index++) {
      bytes[index] = binary.charCodeAt(index)
    }
    return bytes
  } catch {
    return null
  }
}

// Unreadable stored keys cannot shadow a later valid match.
export function hostPublicKeyFingerprint(publicKeyB64: string): string | null {
  const publicKey = decodeBase64(publicKeyB64)
  if (!publicKey || publicKey.length !== 32) {
    return null
  }
  return encodeBase64Url(sha256(publicKey))
}
