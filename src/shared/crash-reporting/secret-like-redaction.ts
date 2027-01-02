import {
  AUTH_SCHEME,
  HORIZONTAL_SPACE,
  NEXT_DIAGNOSTIC,
  quotedCredentialSpan,
  wrappedValueStart
} from '../observability/credential-assignment-redaction'
import { replaceSecretKeys } from '../observability/secret-key-shapes'
import {
  BEARER_PATTERN,
  CREDENTIAL_URL_PATTERN,
  PRIVATE_KEY_PATTERNS,
  SECRET_KEY,
  SECRET_PATTERNS
} from './secret-patterns'

const SECRET_KEY_END = String.raw`(?:\\?["'])?\s*[:=]`
const NEXT_SECRET = String.raw`[\s,;&{]{0,8}\\?["']?\b${SECRET_KEY}${SECRET_KEY_END}`
const SECRET_NAME = new RegExp(`^${SECRET_KEY}$`, 'i')
const protectsName = (name: string) => SECRET_NAME.test(name)
const independentSecretLabel = (label: string, name: string) =>
  /^\w/.test(label) && protectsName(name)
const SECRET_LABEL = new RegExp(
  String.raw`\b(?:(${SECRET_KEY})${SECRET_KEY_END}(?!${NEXT_DIAGNOSTIC})|authorization${SECRET_KEY_END}(?=\s*${AUTH_SCHEME}\s))\s*`,
  'gi'
)
const BARE_SECRET_VALUE = new RegExp(String.raw`(?!${NEXT_SECRET}\s*[^=,;&\s])[^&\s,;]+`, 'iy')

const CJK_LABEL_QUOTE = String.raw`(?:\\?["']|[\u201d\u2019\u300d\u300f])?`
const CJK_KEY_END = String.raw`${CJK_LABEL_QUOTE}(?:\s*[:=\uff1a\uff1d])+`
// Fullwidth punctuation ends a value only before CJK text, a space or the end; a password may hold it.
const CJK_VALUE_END = String.raw`[\uff0c\u3002\uff1b\u3001\uff01\uff1f\u2026\uff08\uff09\u201d\u2019\u300d\u300f](?:[\s\u3040-\u9fff\uac00-\ud7a3]|$)`
// A short number after the ja or ko word for token is a usage count, not a credential.
const CJK_TOKEN_COUNT = String.raw`\s*\d{1,5}(?:[\s,;\u3040-\u9fff\uac00-\ud7a3]|${CJK_VALUE_END}|$)`
// Orca's own zh, zh-Hant, ja and ko words for password, passphrase and token, and the Chinese ones for key.
const CJK_SECRET_WORD = String.raw`(?:\u5bc6[\u7801\u78bc\u94a5\u9470]|\u91d1\u9470|\u53e3\u4ee4|\u4ee4\u724c|\u6b0a\u6756|\u30d1\u30b9(?:\u30ef\u30fc\u30c9|\u30d5\u30ec\u30fc\u30ba)|\ube44\ubc00\ubc88\ud638|\uc554\ud638(?:\s?\ubb38\uad6c)?|(?:\u30c8\u30fc\u30af\u30f3|\ud1a0\ud070)(?!${CJK_KEY_END}${CJK_TOKEN_COUNT}))`
// Input methods type a fullwidth colon or equals sign, also after an English key.
const CJK_SECRET_KEY = String.raw`(?:${CJK_SECRET_WORD}|\b${SECRET_KEY}(?=${CJK_LABEL_QUOTE}\s*[\uff1a\uff1d]))`
// Only the full ja and ko "API key": alone, their words for key also mean a keyboard key. Not in
// CJK_SECRET_VALUE, so that a value never ends earlier because of it.
const CJK_API_KEY = String.raw`api ?(?:\u30ad\u30fc|\ud0a4)`
const CJK_SECRET_LABEL = new RegExp(
  String.raw`(${CJK_SECRET_KEY}|${CJK_API_KEY})${CJK_KEY_END}(?!${NEXT_DIAGNOSTIC})\s*`,
  'gi'
)
// Stands in for an English label that a path took with it, until the last pass. To the rules in between,
// this private-use character reads like the bracket before it.
export const LABEL_AFTER_PATH = '\ue000'
const LABEL_AFTER_PATH_WITH_KEY_END = String.raw`${LABEL_AFTER_PATH}(?:["'\x60]?${HORIZONTAL_SPACE}[:=])?${HORIZONTAL_SPACE}`
const NESTED_SECRET_LABEL = new RegExp(
  `${CJK_SECRET_LABEL.source}|${LABEL_AFTER_PATH_WITH_KEY_END}`,
  'gi'
)
// The closing quote \u2019 is also the apostrophe: before a letter or digit the value goes on.
const APOSTROPHE = String.raw`\u2019(?=[\w\u00c0-\u052f])`
const CJK_SECRET_VALUE = new RegExp(
  String.raw`\u201c[^\r\n\u201d]*\u201d?|\u2018[^\r\n\u2019]*(?:${APOSTROPHE}[^\r\n\u2019${LABEL_AFTER_PATH}]*)*\u2019?|\u300c[^\r\n\u300d]*\u300d?|\u300e[^\r\n\u300f]*\u300f?|(?:(?!${CJK_SECRET_KEY}${CJK_KEY_END}|${CJK_VALUE_END})[^&\s,;${LABEL_AFTER_PATH}])+`,
  'iy'
)
// Tried in this order: an open quote after "API key" must not hide that the path ends at another label.
const CJK_LABELS_AT_PATH_END = [CJK_SECRET_KEY, CJK_API_KEY].map(
  (key) =>
    new RegExp(
      String.raw`${key}${CJK_KEY_END}(?:([\u201c\u2018\u300c\u300e])(?:(?<=\u201c)[^\u201c\u201d]*|(?<=\u2018)[^\u2018\u2019]*|(?<=\u300c)[^\u300c\u300d]*|(?<=\u300e)[^\u300e\u300f]*))?$`,
      'i'
    )
)

// The Korean passphrase and the ja and ko "API key" labels have a space, where a path stops.
const CJK_WORD_AFTER_SPACE = new RegExp(
  String.raw`^ (?:\ubb38\uad6c|\u30ad\u30fc|\ud0a4)${CJK_KEY_END}`
)
const CJK_APOSTROPHE_AT_PATH_END = new RegExp(
  String.raw`(?:${CJK_SECRET_KEY}|${CJK_API_KEY})${CJK_KEY_END}\u2018[^\u2018\u2019]*(?:${APOSTROPHE}[^\r\n\u2018\u2019${LABEL_AFTER_PATH}]*)*$`,
  'i'
)

function secretValueEnd(input: string, start: number, bareValue: RegExp): number | undefined {
  const quoted = quotedCredentialSpan(input, start, protectsName)
  if (quoted) {
    return quoted.end
  }
  bareValue.lastIndex = start
  return bareValue.test(input) ? bareValue.lastIndex : undefined
}

/** Also covers the value of a label inside this value: "token " reads as an auth scheme, even before a fullwidth colon. */
function cjkSecretValueEnd(input: string, start: number, valueStart: number): number | undefined {
  // A bare or CJK-quoted value ends at the same place from any start inside it. Scan it only once.
  const endByQuote = new Map<string, number>()
  let end: number | undefined
  let at = valueStart
  let from = start
  for (;;) {
    const quote = /["'\\\u201c\u2018\u300c\u300e]/.exec(input.charAt(at))?.[0] ?? ''
    if (/["'\\]/.test(quote) || at >= (endByQuote.get(quote) ?? 0)) {
      const valueEnd = secretValueEnd(input, at, CJK_SECRET_VALUE)
      if (valueEnd !== undefined) {
        endByQuote.set(quote, valueEnd)
        end = Math.max(end ?? 0, valueEnd)
      }
    }
    NESTED_SECRET_LABEL.lastIndex = from
    const nested = end === undefined ? null : NESTED_SECRET_LABEL.exec(input)
    if (!nested || nested.index >= end!) {
      return end
    }
    from = NESTED_SECRET_LABEL.lastIndex
    at = wrappedValueStart(input, from, independentSecretLabel, false) ?? from
  }
}

// The label's own quote and colon are still there when they stood after a quoted path.
const LABEL_LEFT_AT_END = new RegExp(`${LABEL_AFTER_PATH}["'\x60]?[:=]?$`)
const LABEL_AT_PATH_END = new RegExp(
  String.raw`\b(?:${SECRET_KEY}|authorization|bearer)(?:\\?["'\x60])?[:=]?\\?$`,
  'i'
)
const SAME_LINE_KEY_END = String.raw`(?:\\?["'\x60])?${HORIZONTAL_SPACE}[:=]`
const SAME_LINE_SCHEME = String.raw`(?=${HORIZONTAL_SPACE}${AUTH_SCHEME}(?!\S)${HORIZONTAL_SPACE}\S)`
const BEARER_TOKEN = String.raw`(?=${HORIZONTAL_SPACE}[A-Za-z0-9._~+/-]{20})`
// A value must start on the same line. A backslash and a space there are more of the path.
const LABEL_WITH_VALUE = new RegExp(
  String.raw`(?:${SECRET_KEY}${SAME_LINE_KEY_END}|authorization${SAME_LINE_KEY_END}${SAME_LINE_SCHEME}|bearer${BEARER_TOKEN})${HORIZONTAL_SPACE}(?!\\ )[^\s,;&]`,
  'iy'
)
const VALUE_AFTER_PATH = new RegExp(
  String.raw`(?<=\[redacted(?:-path|-secret)?\])${LABEL_AFTER_PATH_WITH_KEY_END}`,
  'g'
)

/** A path that ran into a secret's label leaves a fixed label behind, never text from the path, so the
 *  value after it is still found. */
export function redactPath(path: string, ...args: (string | number)[]): string {
  const input = String(args.at(-1))
  const offset = Number(args.at(-2))
  const label = LABEL_AT_PATH_END.exec(path)
  LABEL_WITH_VALUE.lastIndex = offset + (label?.index ?? 0)
  const rest = input.slice(offset + path.length)
  // Before a backslash the path goes on, and a later rule needs the marker next to it.
  const pathGoesOn = rest.startsWith('\\')
  const marker =
    !pathGoesOn && (LABEL_LEFT_AT_END.test(path) || (label && LABEL_WITH_VALUE.test(input)))
      ? LABEL_AFTER_PATH
      : ''

  const cutWord =
    (CJK_WORD_AFTER_SPACE.test(rest) && /(?:\uc554\ud638|api)$/i.exec(path)?.[0]) || ''
  const colon = /^(?:\s*[:=\uff1a\uff1d])?/.exec(rest)?.[0] ?? ''
  const cjkLabel = pathGoesOn
    ? undefined
    : CJK_LABELS_AT_PATH_END.map((pattern) => pattern.exec(path + colon)).find(Boolean)
  if (!cjkLabel && !pathGoesOn && CJK_APOSTROPHE_AT_PATH_END.test(path)) {
    // Ends past an apostrophe too, in a letter that is no \w, so a label right after it is still found.
    return `[redacted-path]password\uff1a\u2018\u2019\u00e9${marker}${cutWord}`
  }
  if (!cjkLabel) {
    return `[redacted-path]${marker}${cutWord}`
  }
  // An open CJK quote keeps both, in case a value before the path takes the label with it.
  return `[redacted-path]password\uff1a${cjkLabel[1] ? cjkLabel[1] + marker : ''}${cutWord}`
}

/** Runs on text the other rules have cleaned, so it can only hide more than they do. */
export function redactSecretsAfterPaths(text: string): string {
  const input = redactSecretAssignments(text, CJK_SECRET_LABEL)
  const parts: string[] = []
  let copiedThrough = 0
  for (const match of input.matchAll(VALUE_AFTER_PATH)) {
    if (match.index < copiedThrough) {
      continue
    }
    const start = match.index + match[0].length
    const valueStart = wrappedValueStart(input, start, independentSecretLabel, false) ?? start
    const end = secretValueEnd(input, valueStart, CJK_SECRET_VALUE) ?? valueStart
    parts.push(input.slice(copiedThrough, match.index), ',password=[redacted]')
    // Also take what is glued to a closing quote.
    CJK_SECRET_VALUE.lastIndex = end
    copiedThrough = CJK_SECRET_VALUE.test(input) ? CJK_SECRET_VALUE.lastIndex : end
  }
  parts.push(input.slice(copiedThrough))
  return parts.join('')
}

function redactSecretAssignments(input: string, secretLabel = SECRET_LABEL): string {
  const parts: string[] = []
  let copiedThrough = 0
  secretLabel.lastIndex = 0
  for (let match = secretLabel.exec(input); match; match = secretLabel.exec(input)) {
    const start = secretLabel.lastIndex
    const valueStart = wrappedValueStart(input, start, independentSecretLabel, !match[1])
    if (valueStart === undefined) {
      continue
    }
    const end =
      secretLabel === CJK_SECRET_LABEL
        ? cjkSecretValueEnd(input, start, valueStart)
        : secretValueEnd(input, valueStart, BARE_SECRET_VALUE)
    if (end === undefined) {
      // Every label already scanned leads to the same rejected value.
      secretLabel.lastIndex = valueStart
      continue
    }
    const next = input.slice(start, valueStart)
    const keep =
      /[\r\n\u2028\u2029]/.test(match[0]) &&
      /^(?:[A-Z_][A-Z0-9_]*[ \t]*=|\\?["'][\w-]+\\?["'][ \t]*[:=])[ \t]*$/.test(next)
    parts.push(
      input.slice(copiedThrough, match.index),
      !match[1] ? match[0] : keep ? input.slice(match.index, valueStart) : `${match[1]}=`,
      match[1] ? '[redacted]' : '[redacted-secret]',
      LABEL_LEFT_AT_END.test(input.slice(valueStart, end)) ? LABEL_AFTER_PATH : ''
    )
    copiedThrough = end
    secretLabel.lastIndex = end
  }
  parts.push(input.slice(copiedThrough))
  return parts.join('')
}

/** `value` with tokens, keys, credentialed URLs and `password=`-style assignments redacted, and
 *  nothing else touched. */
export function redactSecretLike(value: string): string {
  let redacted = redactPrivateKeyBlocks(value)
  redacted = redacted.replace(CREDENTIAL_URL_PATTERN, '[redacted-credential]@')
  redacted = redactSecretAssignments(redacted)
  // After assignments and Bearer values, which a marker inside would cut short.
  redacted = replaceSecretKeys(
    redacted.replace(BEARER_PATTERN, '[redacted-secret]'),
    () => '[redacted-secret]'
  )
  for (const pattern of SECRET_PATTERNS) {
    redacted = redacted.replace(pattern, '[redacted-secret]')
  }
  return redacted
}

export function redactPrivateKeyBlocks(value: string): string {
  return PRIVATE_KEY_PATTERNS.reduce(
    (redacted, pattern) => redacted.replace(pattern, '[redacted-secret]'),
    value
  )
}

export { containsSecretLike } from './contains-secret-like'
