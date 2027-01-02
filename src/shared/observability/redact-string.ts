import {
  HORIZONTAL_SPACE,
  QUOTED_LINE_VALUE,
  isCredentialName,
  redactCredentialAssignments,
  redactShortPasswordAssignments
} from './credential-assignment-redaction'
import { ESCAPE, replaceSecretKeys } from './secret-key-shapes'
import { redactServerPaths } from './server-path-redaction'

export type RedactorMode = 'client' | 'server'

// Apply idempotent redaction at sink write, bundle collection and server ingest.
// Server mode also strips product-telemetry identity keys.
// Envelope bounds limit size; truncating attributes would lose diagnostic stack tails.

// With what is left of a value the shared key list took a part of.
const STANDALONE_BEARER =
  /\bBearer\s+(?:\[redacted:[\w-]+\](?=\.*[\w~+/=-]))?[A-Za-z0-9._~+/=-]+(?:\[redacted:[\w-]+\][A-Za-z0-9._~+/=-]*)*/gi

// Directly after an escape such as `\n` or `%22`, whose last character reads as part of the word. Not inside a
// folder name such as `Data%20Bearer x Files`, where a marker would cut the path short.
export const bearerAfterEscape = (space: string): string =>
  String.raw`Bearer(?<=${ESCAPE}Bearer)(?<![\\/][^\s\\/:,;!?"'\x60<>)=]{0,100}%[\da-f]{2,8}Bearer)${space}+`
const MARKER = String.raw`\[redacted:[\w-]+\]`
// Not when it may hold the start of a label, address or path, which the rules for those would then miss.
const NO_LABEL = '(?<!(?:key|token|secret|pass(?:word|wd|phrase)?|pwd|bearer|authorization))'
const SLASH = String.raw`(?<=[A-Za-z0-9./])\/(?!(?:Users|home)\/)`
const JOINED_ON = String.raw`:\S|\\\/|(?<=~)\\|["']\w`
// With a digit, so prose stays.
export const bearerValue = (length: number): string =>
  String.raw`(?=(?:[A-Za-z._~+/-]|${MARKER}){0,200}\d)` +
  String.raw`(?:[A-Za-z0-9._~+-]|${SLASH}|${MARKER}){${length},}` +
  String.raw`${NO_LABEL}=*(?![A-Za-z0-9._~+/=-]|${JOINED_ON})`
/** Keep group 1, the word and its space: the rules that run later then find the same text before the value. */
export const bearerValueAfterEscape = (space: string, length: number): RegExp =>
  new RegExp(`(${bearerAfterEscape(space)})${bearerValue(length)}`, 'gi')
const BEARER_VALUE_AFTER_ESCAPE = bearerValueAfterEscape(String.raw`\s`, 1)

// A percent sign, also when it is encoded again.
const PERCENT = '%(?:25){0,3}'
// After a whole escape or no letter or digit. Not in the user part of a URL, which has its own rules.
const BEARER_WORD =
  String.raw`Bearer(?<=(?:(?<![A-Za-z0-9])|${ESCAPE})Bearer)` +
  String.raw`(?<!:\/\/[^\s\/?#&,;"'\x60]{0,100}Bearer)`
/**
 * The value alone after `Bearer%20`, `Bearer+` or `Bearer\u0020`, with a digit and at least `length` long.
 * Run it after the other rules, so it takes nothing from them. Another pass may follow: the limits on what
 * is joined on keep the labels, addresses and paths it looks for.
 */
export function bearerValueAfterEncodedSpace(length: number): RegExp {
  const valueAfter = (space: string, plus: string): string => {
    const more = String.raw`${PERCENT}(?:2[BF]|3D|7E)|\[redacted(?::[\w-]+|[_-]secret)?\]`
    const char = String.raw`(?:[\w.~${plus}-]|${SLASH}|${more})`
    return (
      String.raw`(?<=${BEARER_WORD}${space})(?!\/)(?=(?:(?!\d)${char}){0,200}\d)` +
      String.raw`${char}{${length - 1},}(?!\.)${char}${NO_LABEL}=*` +
      String.raw`(?!\.*(?:[\w~${plus}/=-]|${more})|[.%+]*(?:(?:%\w*)?@|\\{1,4}u002[bf]|${JOINED_ON}))`
    )
  }
  // Where a plus is the space, it ends the value. After another space it is part of it.
  const afterPlus = valueAfter(String.raw`\+`, '')
  const afterCode = valueAfter(String.raw`(?:${PERCENT}20|\\{1,4}u0020)`, '+')
  return new RegExp(`${afterPlus}|${afterCode}`, 'gi')
}
const BEARER_VALUE_AFTER_ENCODED_SPACE = bearerValueAfterEncodedSpace(16)

// Classic 20+-char GitLab PATs (including trailing -/_) and GitLab 17.5+ routable PATs (.01.<crc>).
const GITLAB_PAT_RE =
  /(?<![A-Za-z0-9])glpat-([A-Za-z0-9_-]{20,}(?:\.[0-9a-zA-Z]{2}\.[0-9a-zA-Z]{7,})?)/g

// Require mixed case or letters with digits so worded/repeated placeholders stay readable.
function hasMixedTokenChars(body: string): boolean {
  const hasLower = /[a-z]/.test(body)
  const hasUpper = /[A-Z]/.test(body)
  const hasDigit = /\d/.test(body)
  return (hasLower && hasUpper) || (hasDigit && (hasLower || hasUpper))
}

function replaceMixedToken(pattern: RegExp): (input: string, marker: string) => string {
  return (input, marker) =>
    input.replace(pattern, (match, body: string) => (hasMixedTokenChars(body) ? marker : match))
}

type ProviderPattern =
  | { tag: string; re: RegExp }
  | { tag: string; replace: (input: string, marker: string) => string }

// Looser than the shared key list, which runs first. sk-ant- before sk-, so it keeps its tag.
const PROVIDER_PATTERNS: ProviderPattern[] = [
  { tag: 'anthropic-key', re: /sk-ant-[a-zA-Z0-9_-]{40,}/g },
  { tag: 'openai-key', re: /sk-(?:proj-)?[a-zA-Z0-9_-]{32,}/g },
  { tag: 'github-token', re: /gh[pousr]_[A-Za-z0-9]{36,}/g },
  { tag: 'github-token', re: /github_pat_[A-Za-z0-9_]{22,}/g },
  { tag: 'gitlab-token', replace: replaceMixedToken(GITLAB_PAT_RE) },
  {
    tag: 'aws-access-key-id',
    re: /AKIA[0-9A-Z]{16}|(?<![A-Za-z0-9])ASIA[0-9A-Z]{16}(?![A-Za-z0-9])/g
  },
  {
    tag: 'aws-secret-access-key',
    re: /aws_secret_access_key\s*[:=]\s*[A-Za-z0-9/+=]{40}/gi
  },
  { tag: 'slack-token', re: /xox[baprsoe]-[A-Za-z0-9-]{10,}/g },
  { tag: 'slack-token', re: /(?<![A-Za-z0-9])xapp-\d-[A-Za-z0-9-]{10,}/g },
  {
    tag: 'pem',
    // Keep complete blocks independent and remove unfinished secret suffixes.
    re: /-----BEGIN [A-Z ]+-----[\s\S]*?(?:-----END [A-Z ]+-----|(?![\s\S]))/g
  }
]

// Strip both user:pass@ and token@ while retaining host/path diagnostics.
// After user: a raw delimiter still belongs to the password; before it, it ends the authority.
const URL_USERINFO = /(https?:\/\/)(?:[^\s/?#"<>]+|[^\s/@:?#"<>]*:[^\s/@]+)@/gi
// Other schemes keep a bare user (ssh://git@host); only user:password@ goes; the user may hold @.
// The password may mix @ with # or ?. It goes past the first # or ? to a later @ only when no :
// or = sits between the @ before that mark and the later @, so a key=value stays whole for the
// rules that run after this one.
// Digits are a port only before a character that ends an address in text (redis://c:6379,a@b.c);
// 12.x or 2024!x is a password. An image tag before @sha256:<hex> stays; @sha256:5432 is a host.
// The user is a [redacted:x] marker, or opens with no bracket and may hold markers (%20[redacted:x]),
// so no IPv6 host is one; file:// has a drive.
// A marker holds no /, which keeps a failed scan from running into the rest of the text.
const URL_PASSWORD =
  /(\b(?!file:)[a-z][a-z0-9+.-]{1,31}:\/\/)(?:\[redacted[\w:-]*\]|(?!\[)[^\s/:?#"<>[\]]*(?:\[redacted[\w:-]*\][^\s/:?#"<>[\]]*)*):(?!\d{1,5}[,;'`)\]}|&?#\\])(?:(?:[^\s/?#"<>]*@)?[^\s/?#"<>@:=]*[?#][^\s/:="<>]*|[^\s/?#"<>]*|[^\s/@"<>]+)@(?!sha\d+:(?!\d{1,5}(?:[^0-9a-f]|$)))/gi

// `--token value` has no = or : for the rules above. Precision first: only a token-shaped value is
// hidden, and only when an argument can end right after it. Short, dotted or unusual ones stay.
const FLAG_ARGUMENT =
  /(?<![\w-])(--(?!no-|with-)([a-z][\w-]*)[ \t]+((?:\\?["'])?))((?:(?<=["'])-)?[a-z0-9_~+][a-z0-9_~+-]*={0,2})(?=\3(?:$|[\s)\]};,|&><]|(?<=["']):(?:\s|$)|(?:\\?"|['`])(?=$|[\s)\]};,|&><"'`:])))/gi

// Only a closed quote, an explicit separator or a prior environment pass can delimit log fields.
const MARKED_FIELD = String.raw`(?:(?<quote>\\?["'])\[redacted:labeled-kv\]\k<quote>|\[redacted:env-value\])(?=(?:[ \t]+[a-z][\w-]*=[\w.-]+)+[ \t]*$)`
// Match whole multiline .env values, including Bearer tails, but skip empty values.
const ENV_LINE = new RegExp(
  String.raw`^${HORIZONTAL_SPACE}([A-Z_][A-Z0-9_]*)${HORIZONTAL_SPACE}=${HORIZONTAL_SPACE}(?:${MARKED_FIELD}|${QUOTED_LINE_VALUE}${HORIZONTAL_SPACE}|\S.*)`,
  'my'
)
// Match the engine’s non-ASCII horizontal whitespace semantics (NBSP, BOM…) without crossing lines.
const HORIZONTAL_WHITESPACE_RUN = /[^\S\r\n\u2028\u2029]*/y
// Scan regex line terminators without invoking the regex engine for no-match lines.
const LINE_TERMINATORS = ['\n', '\r', '\u2028', '\u2029'] as const

function redactProviderShapes(input: string): string {
  let out = replaceSecretKeys(input, (kind) => `[redacted:${kind}]`)
  for (const pattern of PROVIDER_PATTERNS) {
    const marker = `[redacted:${pattern.tag}]`
    out = 're' in pattern ? out.replace(pattern.re, marker) : pattern.replace(out, marker)
  }
  // Before the other rules: a path or label before it would take its "Bearer" and leave the value.
  return out.replace(BEARER_VALUE_AFTER_ESCAPE, '$1[redacted:labeled-kv]')
}

/** Redacts concrete provider tokens, Bearer values, and URL credentials without rewriting prose or .env lines. */
export function redactProviderTokens(input: string): string {
  if (typeof input !== 'string' || input.length === 0) {
    return input
  }
  return redactProviderShapes(input)
    .replace(STANDALONE_BEARER, '[redacted:labeled-kv]')
    .replace(URL_USERINFO, '$1[redacted]@')
    .replace(URL_PASSWORD, '$1[redacted]@')
    .replace(BEARER_VALUE_AFTER_ENCODED_SPACE, '[redacted:labeled-kv]')
}

/** Idempotent so sink, bundle and server passes can safely repeat. */
export function redactString(input: string, mode: RedactorMode = 'client'): string {
  if (typeof input !== 'string' || input.length === 0) {
    return input
  }
  // Assignment rewrites can otherwise erase the markers identifying whole credentials.
  // Redaction tags are stable identifiers used by external NDJSON tools.
  let out = redactProviderShapes(input)

  out = redactCredentialAssignments(out).replace(STANDALONE_BEARER, '[redacted:labeled-kv]')

  // Provider shapes run first to retain specific tags in URL userinfo.
  out = out.replace(URL_USERINFO, '$1[redacted]@').replace(URL_PASSWORD, '$1[redacted]@')

  // Labeled redaction wins over coincidental .env-shaped substrings.
  out = redactShortPasswordAssignments(redactEnvironmentLines(out))

  out = redactFlagArguments(mode === 'server' ? redactServerPaths(out) : out)
  return out.replace(BEARER_VALUE_AFTER_ENCODED_SPACE, '[redacted:labeled-kv]')
}

function redactFlagArguments(input: string): string {
  return input.replace(
    FLAG_ARGUMENT,
    (match, flag: string, name: string, _quote: string, value: string) =>
      isCredentialName(name) && value.length >= 16 && /[a-z]/i.test(value) && /\d/.test(value)
        ? `${flag}[redacted:labeled-kv]`
        : match
  )
}

/** Scan horizontal ASCII whitespace directly; defer non-ASCII semantics to the regex engine. */
function skipHorizontalWhitespace(input: string, index: number): number {
  const length = input.length
  while (index < length) {
    const code = input.charCodeAt(index)
    if (code === 0x20 || code === 0x09 || code === 0x0b || code === 0x0c) {
      index++
    } else if (code < 0x80) {
      return index
    } else {
      HORIZONTAL_WHITESPACE_RUN.lastIndex = index
      HORIZONTAL_WHITESPACE_RUN.test(input)
      if (HORIZONTAL_WHITESPACE_RUN.lastIndex === index) {
        return index
      }
      index = HORIZONTAL_WHITESPACE_RUN.lastIndex
    }
  }
  return index
}

function redactEnvironmentLines(input: string): string {
  const parts: string[] = []
  let copiedThrough = 0
  let start = 0
  // Search each terminator kind once per occurrence; -2 is unsearched, -1 exhausted.
  const nextTerminator = [-2, -2, -2, -2]
  while (start < input.length) {
    const content = skipHorizontalWhitespace(input, start)
    if (content === input.length) {
      break
    }
    // Leading whitespace cannot change the first key character; reject impossible starts once.
    const code = input.charCodeAt(content)
    if ((code >= 0x41 && code <= 0x5a) || code === 0x5f) {
      ENV_LINE.lastIndex = start
      const match = ENV_LINE.exec(input)
      if (match) {
        parts.push(input.slice(copiedThrough, start), `${match[1]}=[redacted:env-value]`)
        copiedThrough = ENV_LINE.lastIndex
        start = copiedThrough + 1
        continue
      }
    }
    let terminator = -1
    for (let kind = 0; kind < LINE_TERMINATORS.length; kind++) {
      let next = nextTerminator[kind]!
      if (next !== -1 && next < content) {
        next = input.indexOf(LINE_TERMINATORS[kind]!, content)
        nextTerminator[kind] = next
      }
      if (next !== -1 && (terminator === -1 || next < terminator)) {
        terminator = next
      }
    }
    if (terminator === -1) {
      break
    }
    start = terminator + 1
  }
  if (parts.length === 0) {
    return input
  }
  parts.push(input.slice(copiedThrough))
  return parts.join('')
}
