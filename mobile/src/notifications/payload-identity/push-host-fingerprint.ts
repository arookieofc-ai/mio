import { hostPublicKeyFingerprint } from '../../transport/encryption/host-public-key-fingerprint'

const HOST_FINGERPRINT_LENGTH = 16

export function deriveHostFingerprint(publicKeyB64: string): string | null {
  return hostPublicKeyFingerprint(publicKeyB64)?.slice(0, HOST_FINGERPRINT_LENGTH) ?? null
}

export function resolveHostIdForFingerprint(
  fingerprint: string,
  hosts: readonly { readonly id: string; readonly publicKeyB64: string }[]
): string | null {
  if (fingerprint.length !== HOST_FINGERPRINT_LENGTH) {
    return null
  }
  for (const host of hosts) {
    if (deriveHostFingerprint(host.publicKeyB64) === fingerprint) {
      return host.id
    }
  }
  return null
}
