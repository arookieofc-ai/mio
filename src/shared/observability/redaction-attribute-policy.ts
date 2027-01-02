import { isShortPasswordName } from './credential-assignment-redaction'
import type { RedactorMode } from './redactor'

const CLIENT_ATTR_BLOCKLIST = new Set([
  'env',
  'environment',
  'env_vars',
  'api_key',
  'api-key',
  'apikey',
  'authorization',
  'bearer',
  'cookie',
  'password',
  'set-cookie',
  'secret',
  'token',
  'proxy-authorization',
  'headers.authorization'
])

const SERVER_ATTR_BLOCKLIST_EXTRA = new Set([
  'install_id',
  'installid',
  'distinct_id',
  'distinctid'
])

export function shouldDropAttributeKey(key: string, mode: RedactorMode): boolean {
  const normalizedKey = key.toLowerCase()
  const normalized = normalizedKey.replace(/[^a-z0-9]+/g, '')
  if (CLIENT_ATTR_BLOCKLIST.has(normalizedKey)) {
    return true
  }
  if (
    isShortPasswordName(key) ||
    /\b(api[-_]?key|token|secret|password|bearer|authorization|private[-_]?key)\b/i.test(key) ||
    /(apikey|token|secret|password|passphrase|authorization|bearer|privkey|privatekey)/.test(
      normalized
    )
  ) {
    return true
  }
  return mode === 'server' && SERVER_ATTR_BLOCKLIST_EXTRA.has(normalizedKey)
}
