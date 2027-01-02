import { common, createLowlight } from 'lowlight'
import { detectMobileFileLanguage } from './mobile-file-language'

export type MobileSyntaxTokenKind =
  | 'plain'
  | 'comment'
  | 'keyword'
  | 'string'
  | 'number'
  | 'type'
  | 'function'
  | 'variable'
  | 'meta'
  | 'tag'

export type MobileSyntaxSegment = {
  text: string
  kind: MobileSyntaxTokenKind
}

export type MobileHighlightedDiffLine<TLine> = TLine & {
  segments: MobileSyntaxSegment[]
  highlighted: boolean
}

type LowlightNode = {
  type: string
  value?: string
  properties?: {
    className?: unknown
  }
  children?: LowlightNode[]
}

const lowlight = createLowlight(common)
const MAX_FILE_HIGHLIGHT_CHARS = 48_000
const MAX_FILE_HIGHLIGHT_SEGMENTS = 3_000
const MAX_DIFF_HIGHLIGHT_CHARS = 24_000
const MAX_DIFF_HIGHLIGHT_LINES = 500
const MAX_DIFF_HIGHLIGHT_SEGMENTS = 4_000
const MAX_DIFF_LINE_HIGHLIGHT_SEGMENTS = 96

// A Map, not an object: fence tags are agent text, and `constructor` must not resolve.
const LANGUAGE_ALIASES = new Map([
  ['javascriptreact', 'javascript'],
  ['jsx', 'javascript'],
  ['typescriptreact', 'typescript'],
  ['tsx', 'typescript'],
  ['sh', 'bash'],
  ['shell', 'bash'],
  ['shellscript', 'bash'],
  ['zsh', 'bash'],
  ['fish', 'bash'],
  ['yml', 'yaml'],
  ['cuda-cpp', 'cpp'],
  ['glimmer-js', 'javascript'],
  ['glimmer-ts', 'typescript'],
  // lowlight has no dotenv grammar; ini covers KEY=value and # comments.
  ['dotenv', 'ini'],
  // HCL assignments, strings and comments use the bundled ini grammar on mobile.
  ['hcl', 'ini']
])

export function resolveMobileSyntaxLanguage(filePath: string, preferredLanguage?: string): string {
  const detected = detectMobileFileLanguage(filePath, preferredLanguage)
  const normalized = LANGUAGE_ALIASES.get(detected) ?? detected
  return lowlight.registered(normalized) ? normalized : 'plaintext'
}

export function highlightMobileCode(
  code: string,
  language: string,
  maxHighlightChars = MAX_FILE_HIGHLIGHT_CHARS,
  maxHighlightSegments = MAX_FILE_HIGHLIGHT_SEGMENTS
): { segments: MobileSyntaxSegment[]; highlighted: boolean } {
  if (code.length === 0) {
    return { segments: [{ text: '', kind: 'plain' }], highlighted: false }
  }

  const normalizedLanguage = LANGUAGE_ALIASES.get(language) ?? language
  if (!lowlight.registered(normalizedLanguage) || normalizedLanguage === 'plaintext') {
    return { segments: [{ text: code, kind: 'plain' }], highlighted: false }
  }

  const highlightLength = getHighlightBoundary(code, maxHighlightChars)
  const highlightedCode = code.slice(0, highlightLength)
  try {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: lowlight hast Root conforms to the structural LowlightNode shape
    const tree = lowlight.highlight(normalizedLanguage, highlightedCode) as LowlightNode
    const segments: MobileSyntaxSegment[] = []
    flattenLowlightNodes(tree.children ?? [], 'plain', segments)
    if (segments.length > maxHighlightSegments) {
      return { segments: [{ text: code, kind: 'plain' }], highlighted: false }
    }
    if (highlightLength < code.length) {
      appendSegment(segments, code.slice(highlightLength), 'plain')
    }
    return { segments, highlighted: true }
  } catch {
    return { segments: [{ text: code, kind: 'plain' }], highlighted: false }
  }
}

export function highlightMobileDiffLines<TLine extends { text: string }>(
  lines: TLine[],
  language: string
): MobileHighlightedDiffLine<TLine>[] {
  let attemptedChars = 0
  let attemptedLines = 0
  let highlightedSegments = 0
  let exhaustedHighlightBudget = false
  const highlights = new Map<string, ReturnType<typeof highlightMobileCode>>()

  return lines.map((line) => {
    const canHighlight =
      !exhaustedHighlightBudget &&
      attemptedLines < MAX_DIFF_HIGHLIGHT_LINES &&
      attemptedChars + line.text.length <= MAX_DIFF_HIGHLIGHT_CHARS &&
      highlightedSegments < MAX_DIFF_HIGHLIGHT_SEGMENTS
    if (!canHighlight) {
      return plainHighlightedLine(line)
    }

    attemptedLines += 1
    attemptedChars += line.text.length
    if (line.text.trim().length === 0) {
      return plainHighlightedLine(line)
    }
    const cached = highlights.get(line.text)
    const result =
      cached ??
      highlightMobileCode(
        line.text,
        language,
        Math.min(MAX_FILE_HIGHLIGHT_CHARS, 8_000),
        MAX_DIFF_LINE_HIGHLIGHT_SEGMENTS
      )
    if (
      !result.highlighted ||
      highlightedSegments + result.segments.length > MAX_DIFF_HIGHLIGHT_SEGMENTS
    ) {
      exhaustedHighlightBudget = true
      return plainHighlightedLine(line)
    }

    highlightedSegments += result.segments.length
    if (cached) {
      return {
        ...line,
        segments: cached.segments.map((segment) => ({ ...segment })),
        highlighted: true
      }
    }
    highlights.set(line.text, result)
    return { ...line, ...result }
  })
}

export function buildPlainMobileDiffSyntaxLines<TLine extends { text: string }>(
  lines: TLine[]
): MobileHighlightedDiffLine<TLine>[] {
  return lines.map((line) => plainHighlightedLine(line))
}

function getHighlightBoundary(code: string, maxHighlightChars: number): number {
  if (code.length <= maxHighlightChars) {
    return code.length
  }
  const boundary = code.lastIndexOf('\n', maxHighlightChars)
  return boundary > 0 ? boundary + 1 : maxHighlightChars
}

function flattenLowlightNodes(
  nodes: LowlightNode[],
  inheritedKind: MobileSyntaxTokenKind,
  segments: MobileSyntaxSegment[]
): void {
  for (const node of nodes) {
    if (node.type === 'text') {
      appendSegment(segments, node.value ?? '', inheritedKind)
    } else if (node.type === 'element') {
      const kind = tokenKindForClasses(node.properties?.className) ?? inheritedKind
      flattenLowlightNodes(node.children ?? [], kind, segments)
    }
  }
}

// Buckets follow highlight.js's GitHub theme, except JSON/YAML keys ('attr') are green.
const TOKEN_GROUPS: readonly [MobileSyntaxTokenKind, readonly string[]][] = [
  ['plain', ['subst']],
  ['comment', ['comment', 'quote']],
  ['keyword', ['keyword', 'doctag', 'template-tag', 'language_']],
  ['tag', ['name', 'selector-tag', 'selector-pseudo', 'attr']],
  ['string', ['string', 'regexp', 'symbol', 'bullet']],
  ['number', ['number', 'literal', 'attribute', 'selector-class', 'selector-id']],
  ['type', ['type', 'built_in']],
  ['function', ['title', 'function']],
  ['variable', ['variable', 'template-variable']],
  ['meta', ['meta', 'section']]
]

const TOKEN_PRIORITY = new Map(
  TOKEN_GROUPS.flatMap(([, tags], priority) => tags.map((tag) => [tag, priority] as const))
)

function tokenKindForClasses(className: unknown): MobileSyntaxTokenKind | null {
  const classes = Array.isArray(className)
    ? className.filter((value): value is string => typeof value === 'string')
    : typeof className === 'string'
      ? className.split(/\s+/)
      : []
  let earliest = TOKEN_GROUPS.length
  for (const value of classes) {
    const priority = TOKEN_PRIORITY.get(value.replace(/^hljs-/, ''))
    if (priority !== undefined && priority < earliest) {
      earliest = priority
    }
  }
  return TOKEN_GROUPS[earliest]?.[0] ?? null
}

function appendSegment(
  segments: MobileSyntaxSegment[],
  text: string,
  kind: MobileSyntaxTokenKind
): void {
  if (!text) {
    return
  }
  const previous = segments.at(-1)
  if (previous?.kind === kind) {
    previous.text += text
    return
  }
  segments.push({ text, kind })
}

function plainHighlightedLine<TLine extends { text: string }>(
  line: TLine
): MobileHighlightedDiffLine<TLine> {
  return {
    ...line,
    segments: [{ text: line.text, kind: 'plain' }],
    highlighted: false
  }
}
