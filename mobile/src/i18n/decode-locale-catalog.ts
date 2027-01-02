import { gunzipSync, strFromU8 } from 'fflate'
import type { SupportedUiLocale } from '../../../src/shared/i18n/ui-locale'
import { decodeBase64Bytes } from '../transport/encryption/base64-byte-codec'

export type LocaleCatalog = Readonly<Record<string, unknown>>

function isLocaleCatalog(value: unknown): value is LocaleCatalog {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function decodeLocaleCatalog(encoded: string, locale: SupportedUiLocale): LocaleCatalog {
  const parsed: unknown = JSON.parse(strFromU8(gunzipSync(decodeBase64Bytes(encoded))))
  if (!isLocaleCatalog(parsed)) {
    throw new Error(`Invalid bundled locale catalog for ${locale}`)
  }
  return parsed
}
