import type { RuledScreen } from './screen-input-veto'

// Why String.raw: the bundle must stay ASCII, and oxfmt unescapes \uXXXX in regex literals.
const COMPOSER_RULE_RE = new RegExp(String.raw`^\u2500{8,}$`)
const COMPOSER_CARET_RE = /^>(?:$|\s)/
const SIGNING_IN_LINE_RE = new RegExp(String.raw`^(?:[\u2800-\u28ff]\s*)?signing in\.\.\.$`, 'i')
const PICKER_FOOTER_RE = new RegExp(
  String.raw`\u2191\/\u2193|enter\s+(?:select|confirm)|tab\s+complete`,
  'i'
)
const SIGN_IN_SUPERSEDED_RE = new RegExp(
  String.raw`\u2500{8,}|\? for shortcuts|antigravity cli \d|select login method|no authentication methods available|do you trust`,
  'i'
)
const COMPOSER_TAIL_RE = new RegExp(String.raw`\u2500{8,}|\? for shortcuts|antigravity cli \d`, 'i')
const NOT_SIGNED_IN_SPLASH_BANNER = 'you are currently not signed in.'
const MAX_FOOTER_ROWS = 8
const MAX_COMPOSER_DRAFT_ROWS = 20
const SIGNING_IN_TAIL_LINES = 3

function nonBlankTrimmed(lines: readonly string[]): string[] {
  const result: string[] = []
  for (const line of lines) {
    const trimmed = line.trim()
    if (trimmed.length > 0) {
      result.push(trimmed)
    }
  }
  return result
}

/** True while agy's sign-in splash (`Signing in...`) owns the visible screen with no composer or login menu below it. */
export function isAntigravitySigningInScreen(lines: readonly string[]): boolean {
  const rows = nonBlankTrimmed(lines)
  if (rows.length === 0) {
    return false
  }
  const scanStart = Math.max(0, rows.length - SIGNING_IN_TAIL_LINES)
  for (let i = rows.length - 1; i >= scanStart; i -= 1) {
    const row = rows[i]
    if (SIGN_IN_SUPERSEDED_RE.test(row)) {
      return false
    }
    if (SIGNING_IN_LINE_RE.test(row)) {
      return true
    }
  }
  return false
}

/** Tail fallback for `Signing in...` when no caught-up screen model is available. */
export function isAntigravitySigningInTail(tail: string): boolean {
  const normalized = tail.toLowerCase()
  // agy spinner ticks (`\r ⣯ `) overwrite the partial `Signing in...` line in the tail buffer, leaving the banner above it.
  const bannerAt = normalized.lastIndexOf(NOT_SIGNED_IN_SPLASH_BANNER)
  if (
    bannerAt !== -1 &&
    !SIGN_IN_SUPERSEDED_RE.test(normalized.slice(bannerAt + NOT_SIGNED_IN_SPLASH_BANNER.length))
  ) {
    return true
  }
  const signingInAt = normalized.lastIndexOf('signing in...')
  if (signingInAt === -1) {
    return false
  }
  const after = normalized.slice(signingInAt + 'signing in...'.length)
  if (SIGN_IN_SUPERSEDED_RE.test(after)) {
    return false
  }
  const before = normalized.slice(0, signingInAt)
  if (before.includes('not signed in.') || before.includes('antigravity cli')) {
    return true
  }
  return isAntigravitySigningInScreen(normalized.split('\n'))
}

/** True once Antigravity's composer rule or shortcuts footer has appeared in tail output. */
export function hasAntigravityComposerInTail(tail: string): boolean {
  return COMPOSER_TAIL_RE.test(tail)
}

function findAntigravityComposerBoxBounds(
  rows: readonly string[]
): { top: number; bottom: number } | null {
  if (rows.length < 3 || isAntigravitySigningInScreen(rows)) {
    return null
  }
  const start = Math.max(0, rows.length - (MAX_FOOTER_ROWS + MAX_COMPOSER_DRAFT_ROWS + 10))
  const rules: number[] = []
  for (let i = start; i < rows.length; i += 1) {
    if (COMPOSER_RULE_RE.test(rows[i])) {
      rules.push(i)
    }
  }
  for (let pair = rules.length - 1; pair >= 1; pair -= 1) {
    const top = rules[pair - 1]
    const bottom = rules[pair]
    const innerRows = bottom - top - 1
    if (innerRows < 1 || innerRows > MAX_COMPOSER_DRAFT_ROWS) {
      continue
    }
    if (rows.length - 1 - bottom > MAX_FOOTER_ROWS + 8) {
      break
    }
    if (!COMPOSER_CARET_RE.test(rows[top + 1])) {
      continue
    }
    if (rows.slice(bottom + 1).some((line) => PICKER_FOOTER_RE.test(line))) {
      return null
    }
    return { top, bottom }
  }
  return null
}

/** True when Antigravity's bordered composer box (`─` / `> ...` / `─`) owns the screen without a picker. */
export function hasAntigravityComposerBox(lines: readonly string[]): boolean {
  return findAntigravityComposerBoxBounds(nonBlankTrimmed(lines)) !== null
}

/** True while Antigravity is still on its sign-in splash or emitted startup OSC 7501 idle before its composer mounted (#64716). */
export function isAntigravityProgramSigningIn(args: {
  isAntigravity: boolean
  sessionBoundary: boolean
  currentCommandHasWorked: boolean
  readCaughtUp: () => RuledScreen | null
  readRuled: () => RuledScreen | null
  waitText: () => string
}): boolean {
  if (!args.isAntigravity) {
    if (!isAntigravitySigningInTail(args.waitText())) {
      return false
    }
    const caughtUp = args.readCaughtUp()
    return caughtUp !== null ? isAntigravitySigningInScreen(caughtUp.lines) : true
  }
  const caughtUp = args.readCaughtUp()
  if (caughtUp !== null) {
    if (caughtUp.alternateScreen || isAntigravitySigningInScreen(caughtUp.lines)) {
      return true
    }
    return (
      args.sessionBoundary &&
      !args.currentCommandHasWorked &&
      !hasAntigravityComposerBox(caughtUp.lines)
    )
  }
  const ruled = args.readRuled()
  if (ruled !== null && (ruled.alternateScreen || isAntigravitySigningInScreen(ruled.lines))) {
    return true
  }
  const tail = args.waitText()
  if (isAntigravitySigningInTail(tail)) {
    return true
  }
  return (
    args.sessionBoundary &&
    !args.currentCommandHasWorked &&
    !(ruled !== null && hasAntigravityComposerBox(ruled.lines)) &&
    !hasAntigravityComposerInTail(tail)
  )
}
