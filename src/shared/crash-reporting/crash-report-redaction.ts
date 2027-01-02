import type {
  CrashReportBreadcrumb,
  CrashReportBreadcrumbInput,
  CrashReportDetailValue
} from './crash-reporting'
import {
  endsInPendingLabel,
  LOWERCASE_PROFILE_NAME_SOURCE,
  QUOTED_FORWARD_SLASH_WSL_PATH_SOURCE,
  redactStackFramePaths,
  SPACED_PROFILE_PATH_SOURCE,
  UNQUOTED_FORWARD_SLASH_WSL_PATH_SOURCE
} from '../observability/server-path-redaction'
import { SECRET_KEY } from './secret-patterns'
import {
  LABEL_AFTER_PATH,
  redactPath,
  redactPrivateKeyBlocks,
  redactSecretLike,
  redactSecretsAfterPaths
} from './secret-like-redaction'
import { sliceAtCodeUnitLimit } from '../text/surrogate-safe-text-slice'
export { containsSecretLike, redactSecretLike } from './secret-like-redaction'

const MAX_STRING_DETAIL_LENGTH = 240
const MAX_STACK_DETAIL_LENGTH = 4_000
const MAX_BREADCRUMB_NAME_LENGTH = 80
const MAX_BREADCRUMBS = 30

// Steps aside after a quote, where the quoted rules take the whole path with its spaces.
const SPACED_PROFILE_PATH = new RegExp(String.raw`(?<!["'\x60])${SPACED_PROFILE_PATH_SOURCE}`, 'gu')
// A path that took a secret's key is left to the generic rules, which keep the key for redactSecretLike.
const SECRET_KEY_IN_PATH = new RegExp(String.raw`\b(?:${SECRET_KEY}(?:[:=]|\\?$)|Bearer$)`, 'i')
// A profile name with a lowercase word is only marked at first. The name and the rest of its path go
// after all other rules, so those find the same labels and values as without this rule.
const LOWERCASE_PROFILE_NAME = new RegExp(
  String.raw`(?<!["'\x60])${LOWERCASE_PROFILE_NAME_SOURCE}`,
  'gu'
)
// Such a path glued to another profile path is the separator that keeps the other name whole.
const SPACED_PROFILE_BEFORE = new RegExp(`${SPACED_PROFILE_PATH_SOURCE}$`, 'u')
const PROFILE_MARKER = '[redacted-path-name]'
const MARKED_PROFILE_PATH =
  /\[redacted-path-name\](?:(?: [^\s\\/]+?){1,3}(?=[\\/[])(?:\\ |[^\s"'`<>)])*)?/g

// Quoted paths retain spaces; unquoted paths outside stack frames stop at whitespace to preserve prose.
const PATH_PATTERNS = [
  // Redact file:// URLs before generic path rules; quoted first so spaces stay intact.
  /(["'`])file:\/\/(?:(?!\1)[^<>\n\r])+\1/gi,
  /\bfile:\/\/[^\s"'`<>)]+/gi,
  new RegExp(QUOTED_FORWARD_SLASH_WSL_PATH_SOURCE, 'gi'),
  new RegExp(UNQUOTED_FORWARD_SLASH_WSL_PATH_SOURCE, 'gi'),
  /(["'`])\/[A-Za-z0-9._-]+\/(?:(?!\1)[^<>\n\r])+\1/g,
  /(["'`])[A-Za-z]:\\(?:(?!\1)[^<>\n\r])+\1/gi,
  /(["'`])\\\\[^\\\s"'`<>\n\r)]+\\(?:(?!\1)[^<>\n\r])+\1/gi,
  SPACED_PROFILE_PATH,
  // A path cut at an escaped space keeps that backslash, which marks its rest for the later rules.
  /(?<![A-Za-z0-9./])\/[A-Za-z0-9._-]+\/(?:\\ |[^\s"'`<>)]*(?<!\\(?= )))/g,
  /(?<![A-Za-z0-9])[A-Za-z]:\\(?:\\ |[^\s"'`<>\n\r)]*)/gi,
  /\\\\[^\\\s"'`<>\n\r)]+\\(?:\\ |[^\s"'`<>\n\r)]*)/gi,
  /%(?:USERPROFILE|APPDATA|LOCALAPPDATA|HOMEDRIVE|HOMEPATH)%[^\s"'`<>)]*/gi
]

// `C:/` and `~` paths, also when a rule above already took the part after `C:` or `~`.
// A dot folder such as `~/.codex` names no user, and failure messages point to it.
const HOME_OR_DRIVE = String.raw`(?:(?<![A-Za-z0-9._/+~-])~(?:[\\/](?!\.)|\[redacted-path)|(?<![A-Za-z0-9])[A-Z]:(?:\/|\[redacted-path))`
// Run last: a path that took a secret's key first would leave its value in plain text.
const LATE_PATH_PATTERNS = [
  new RegExp(String.raw`(["'\x60])${HOME_OR_DRIVE}(?:(?!\1)[^<>\n\r])+\1`, 'gi'),
  new RegExp(String.raw`${HOME_OR_DRIVE}(?:\\ |[^\s"'\x60<>)])+`, 'gi'),
  /\[redacted-path\](?:\\ [^\s"'`<>)]*)+/g
]

export function redactCrashReportFileUrls(value: string): string {
  return value
    .replace(/(["'`])file:\/\/(?:(?!\1)[^<>\n\r])+\1/gi, '[redacted-path]')
    .replace(/\bfile:\/\/[^\s"'`<>)]+/gi, '[redacted-path]')
}

export function sanitizeCrashReportString(
  value: string,
  maxLength = MAX_STRING_DETAIL_LENGTH
): string {
  // A marker already in the text would be taken for ours.
  let sanitized = value.replaceAll(LABEL_AFTER_PATH, '\ufffd')
  // Also before the path rules, which would take the BEGIN marker of a key that directly follows a path.
  sanitized = redactPrivateKeyBlocks(sanitized)
  sanitized = redactStackFramePaths(sanitized, '[redacted-path]')
  sanitized = sanitized.replace(LOWERCASE_PROFILE_NAME, (name, _separator, words, at, text) => {
    if (SPACED_PROFILE_BEFORE.test(text.slice(Math.max(0, at - 600), at + 1))) {
      return name
    }
    // Only error codes follow a name after a space, so no path is left to mark.
    return text[at + name.length] === ' ' ? '[redacted-path]' : `${PROFILE_MARKER}${words}`
  })
  for (const pattern of PATH_PATTERNS) {
    sanitized = sanitized.replace(pattern, (path, ...args) =>
      pattern === SPACED_PROFILE_PATH && SECRET_KEY_IN_PATH.test(path)
        ? path
        : redactPath(path, ...args)
    )
  }
  sanitized = redactSecretLike(sanitized)
  for (const pattern of LATE_PATH_PATTERNS) {
    sanitized = sanitized.replace(pattern, redactPath)
  }
  sanitized = redactSecretsAfterPaths(sanitized)
  // After the secret rules, so a path can't take a label from them.
  sanitized = sanitized.replace(MARKED_PROFILE_PATH, (path, at, text) =>
    endsInPendingLabel(path, text.slice(at + path.length))
      ? path.replaceAll(PROFILE_MARKER, '[redacted-path]')
      : '[redacted-path]'
  )
  return sanitized.length > maxLength
    ? `${sliceAtCodeUnitLimit(sanitized, maxLength)}...`
    : sanitized
}

export function sanitizeCrashReportDetails(
  details: Record<string, unknown>
): Record<string, CrashReportDetailValue> {
  const sanitized: Record<string, CrashReportDetailValue> = {}
  for (const [key, value] of Object.entries(details)) {
    if (typeof value === 'string') {
      const normalizedKey = key.replace(/([a-z0-9])([A-Z])/g, '$1_$2')
      if (/(?:^|_)path$/i.test(normalizedKey)) {
        sanitized[key] = '[redacted-path]'
      } else {
        const maxLength =
          /(?:^|_)(?:stack|component_stack|error_stack|minidump_check_message)$/i.test(
            normalizedKey
          )
            ? MAX_STACK_DETAIL_LENGTH
            : MAX_STRING_DETAIL_LENGTH
        sanitized[key] = sanitizeCrashReportString(value, maxLength)
      }
    } else if (typeof value === 'number' && Number.isFinite(value)) {
      sanitized[key] = value
    } else if (typeof value === 'boolean' || value === null) {
      sanitized[key] = value
    }
  }
  return sanitized
}

export function sanitizeCrashReportBreadcrumbs(
  breadcrumbs: CrashReportBreadcrumbInput[] | undefined
): CrashReportBreadcrumb[] | undefined {
  if (!breadcrumbs || breadcrumbs.length === 0) {
    return undefined
  }

  const sanitized = breadcrumbs
    .slice(-MAX_BREADCRUMBS)
    .map((breadcrumb): CrashReportBreadcrumb | null => {
      if (!breadcrumb.name.trim() || !breadcrumb.createdAt.trim()) {
        return null
      }
      const data = breadcrumb.data ? sanitizeCrashReportDetails(breadcrumb.data) : {}
      const origin = breadcrumb.origin
        ? sliceAtCodeUnitLimit(sanitizeCrashReportString(breadcrumb.origin), 80)
        : ''
      return {
        createdAt: sanitizeCrashReportString(breadcrumb.createdAt),
        name: sliceAtCodeUnitLimit(
          sanitizeCrashReportString(breadcrumb.name),
          MAX_BREADCRUMB_NAME_LENGTH
        ),
        ...(Object.keys(data).length > 0 ? { data } : {}),
        ...(origin ? { origin } : {})
      }
    })
    .filter((breadcrumb): breadcrumb is CrashReportBreadcrumb => breadcrumb !== null)

  return sanitized.length > 0 ? sanitized : undefined
}
