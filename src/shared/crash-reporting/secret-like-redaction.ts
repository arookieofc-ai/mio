import { replaceJwts } from '../observability/jwt-redaction'

const SECRET_PATTERNS = [
  /\bgh[pousr]_[A-Za-z0-9_]{20,}\b/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g,
  /(?<![A-Za-z0-9])glpat-[A-Za-z0-9_-]{20,}(?:\.[0-9a-zA-Z]{2}\.[0-9a-zA-Z]{7,})?/g,
  /\bsk-[A-Za-z0-9_-]{20,}\b/g,
  /\bxox[baprse]-[A-Za-z0-9-]{10,}/g,
  /(?<![A-Za-z0-9])xapp-\d-[A-Za-z0-9-]{10,}/g,
  /(?<![A-Za-z0-9])(?:AKIA|ASIA)[0-9A-Z]{16}(?![A-Za-z0-9])/g,
  /(?<![A-Za-z0-9_-])AIza[0-9A-Za-z_-]{35}(?![A-Za-z0-9_-])/g,
  /(?<![A-Za-z0-9_-])lin_api_[A-Za-z0-9]{40,}(?![A-Za-z0-9_-])/g,
  /\bBearer\s+[A-Za-z0-9._~+/-]{20,}/gi
]
const PRIVATE_KEY_PATTERNS = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
  /-----BEGIN PGP PRIVATE KEY BLOCK-----[\s\S]*?(?:-----END PGP PRIVATE KEY BLOCK-----|$)/g
]
const CREDENTIAL_URL_PATTERN =
  /\b(?<=(?<![A-Za-z0-9._%+-])[.%+-]*)[A-Za-z0-9._%+-]+:[A-Za-z0-9._%+-]+@(?=[^/\s]+)/g
const SECRET_KEY = String.raw`(?:[A-Za-z0-9_]+_)?(?:token|access[_-]?token|refresh[_-]?token|api[_-]?key|client[_-]?secret|secret|password|account[_-]?key|access[_-]?key|private[_-]?key)`
const SECRET_KEY_END = String.raw`(?:\\?["'])?\s*[:=]`
const NEXT_SECRET = String.raw`[\s,;&{]{0,8}\\?["']?\b${SECRET_KEY}${SECRET_KEY_END}`
const BEFORE_NEXT_SECRET = String.raw`(?!${NEXT_SECRET})`
const BEFORE_NEXT_QUOTED_SECRET = String.raw`(?!${NEXT_SECRET}[ \t]*")`
const QUOTED_VALUE_END = String.raw`(?=\r|\n|$)`
const SECRET_ASSIGNMENT_PATTERN = new RegExp(
  String.raw`\b(${SECRET_KEY})${SECRET_KEY_END}\s*(?:\\"(?:${BEFORE_NEXT_SECRET}(?:\\[^"\r\n]|[^"\\\r\n]))*(?:\\"|\\?${QUOTED_VALUE_END}|(?=${NEXT_SECRET}))|"(?:${BEFORE_NEXT_QUOTED_SECRET}(?:\\.|[^"\\\r\n]))*"|"(?:${BEFORE_NEXT_SECRET}(?:\\.|[^"\\\r\n]))*(?:\\?${QUOTED_VALUE_END}|(?=${NEXT_SECRET}))|'[^'\r\n]*(?:'|${QUOTED_VALUE_END})|(?:Bearer[ \t]+)?[^&\s,;]+)`,
  'gi'
)

export function redactPrivateKeyBlocks(value: string): string {
  return PRIVATE_KEY_PATTERNS.reduce(
    (redacted, pattern) => redacted.replace(pattern, '[redacted-secret]'),
    value
  )
}

export function containsSecretLike(value: string): boolean {
  return (
    [...SECRET_PATTERNS, ...PRIVATE_KEY_PATTERNS, CREDENTIAL_URL_PATTERN].some((pattern) =>
      new RegExp(pattern.source, pattern.flags.replace('g', '')).test(value)
    ) || replaceJwts(value, '[redacted-secret]') !== value
  )
}

export function redactSecretLike(value: string): string {
  let redacted = redactPrivateKeyBlocks(value)
  redacted = redacted.replace(CREDENTIAL_URL_PATTERN, '[redacted-credential]@')
  redacted = redacted.replace(
    SECRET_ASSIGNMENT_PATTERN,
    (_match, key: string) => `${key}=[redacted]`
  )
  for (const pattern of SECRET_PATTERNS) {
    redacted = redacted.replace(pattern, '[redacted-secret]')
  }
  return replaceJwts(redacted, '[redacted-secret]')
}
