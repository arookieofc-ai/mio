export const NON_LATIN1 = /[\u0100-\uffff]/
const LATIN1_UPPER_OR_BACKSLASH = 'A-Z\\\\\u00c0-\u00d6\u00d8-\u00de'
const NEEDS_LATIN1_FOLD = new RegExp(`[${LATIN1_UPPER_OR_BACKSLASH}]`)
const OUTSIDE_LATIN1_AND_PRECOMPOSED_CJK =
  '\u0100-\u3040\u3097-\u30a0\u30fb\u30fd-\u33ff\u4dc0-\u4dff\ua000-\uabff\ud7a4-\uffff'
const NEEDS_PATH_NORMALIZATION = new RegExp(
  `[\x00-\x1f${LATIN1_UPPER_OR_BACKSLASH}${OUTSIDE_LATIN1_AND_PRECOMPOSED_CJK}]`
)
const NEEDS_COMPOSITION =
  /[^\x20-\xff\u3041-\u3096\u30a1-\u30fa\u30fc\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7a3]/

const rarestFirst = Array.from('0123456789zxqjkgbvpywfmucldrhsnioate', (letter) => ({
  letter,
  pattern: new RegExp(`[${letter}${letter.toUpperCase()}${OUTSIDE_LATIN1_AND_PRECOMPOSED_CJK}]`)
}))

function requiredPathPatterns(letters: string, covered = '', limit = 2): RegExp[] {
  const patterns: RegExp[] = []
  if (letters.length >= 3) {
    for (const { letter, pattern } of rarestFirst) {
      if (letters.includes(letter) && !covered.includes(letter)) {
        patterns.push(pattern)
        if (patterns.length === limit) {
          break
        }
      }
    }
  }
  return patterns
}

export type QuickOpenQueryTerm = { text: string; withoutSeparators: string | undefined }

export function createQuickOpenStreamQuery(terms: readonly QuickOpenQueryTerm[] | null) {
  const first = terms?.[0]
  const preserveBackslashes = terms?.every(
    (term) => term.withoutSeparators === undefined && !term.text.includes('/')
  )
  const letter =
    first && terms?.length === 1 && /^[a-z]$/.test(first.text)
      ? { lower: first.text, upper: first.text.toUpperCase() }
      : undefined
  const casePattern = !letter && terms?.length ? quickOpenCasePattern(terms) : undefined
  const requiredLetters = (first?.withoutSeparators ?? first?.text ?? '').replaceAll('/', '')
  const patternLimit = first?.withoutSeparators && requiredLetters.length >= 8 ? 3 : 2
  const patterns = requiredPathPatterns(requiredLetters, '', patternLimit)
  const directory = { prefix: '', lowerPrefix: '', preserveBackslashes, casePattern }
  return { letter, requiredLetters, patterns, directory }
}

function quickOpenCasePattern(terms: readonly QuickOpenQueryTerm[]): RegExp | undefined {
  const letters = new Set<string>()
  for (const { text } of terms) {
    if (!/^[a-z0-9]+$/.test(text)) {
      return undefined
    }
    for (const letter of text) {
      if (letter >= 'a') {
        letters.add(letter.toUpperCase())
      }
    }
  }
  return new RegExp(`[${[...letters].join('')}${OUTSIDE_LATIN1_AND_PRECOMPOSED_CJK}]`)
}

export function normalizeQuickOpenQuery(query: string): readonly QuickOpenQueryTerm[] {
  const lowerQuery = composeQuickOpenText(query.trim().replace(/\\/g, '/').toLowerCase())
  const terms = [...new Set(lowerQuery.split(/\s+/))].filter(Boolean).sort()
  return terms.map((text) => ({
    text,
    withoutSeparators:
      text.includes('-') || text.includes('_') ? text.replace(/[-_]/g, '') : undefined
  }))
}

/** True when every earlier term is a prefix of some new term, so new matches are a subset. */
export function narrowsQuickOpenQuery(
  previous: readonly QuickOpenQueryTerm[],
  next: readonly QuickOpenQueryTerm[]
): boolean {
  return previous.every(({ text }) => next.some((term) => term.text.startsWith(text)))
}

export function composeQuickOpenText(text: string): string {
  return NON_LATIN1.test(text) ? text.normalize('NFC') : text
}

export function hasStableQuickOpenOffsets(path: string): boolean {
  return !NON_LATIN1.test(path) || !NEEDS_COMPOSITION.test(path)
}

export function quickOpenCharacterMask(text: string, start = 0): number {
  let mask = 0
  for (let index = start; index < text.length; index++) {
    mask |= 1 << (text.charCodeAt(index) & 31)
  }
  return mask
}

export const WORD_START_BONUS = 5

export function wordStartBonus(path: string, position: number): number {
  if (position === 0) {
    return 0
  }
  const before = path.charCodeAt(position - 1)
  return before === 92 || (before >= 45 && before <= 47) ? WORD_START_BONUS : 0
}

export function createQuickOpenTermProgress(size: number) {
  return {
    prefixLength: 0,
    positions: new Int32Array(size),
    scores: new Int32Array(size),
    inFilename: new Uint8Array(size)
  }
}

export function matchQuickOpenTerm(
  query: string,
  lowerPath: string,
  progress?: ReturnType<typeof createQuickOpenTermProgress>,
  sourceIndex = 0
) {
  const prefixLength = progress?.prefixLength ?? 0
  let last = progress && prefixLength ? progress.positions[sourceIndex]! : -1
  let score = progress && prefixLength ? progress.scores[sourceIndex]! : 0
  for (let index = prefixLength; index < query.length; index++) {
    const position = lowerPath.indexOf(query[index], last + 1)
    if (position === -1) {
      return null
    }
    if (last >= 0) {
      score += position - last - 1
    }
    score -= wordStartBonus(lowerPath, position)
    last = position
  }
  return { score, last }
}

export function isSubsequence(query: string, path: string): boolean {
  let position = -1
  for (let index = 0; index < query.length; index++) {
    position = path.indexOf(query[index], position + 1)
    if (position === -1) {
      return false
    }
  }
  return true
}

type Directory = {
  prefix: string
  lowerPrefix: string
  needsComposition?: boolean
  preserveBackslashes?: boolean
  casePattern?: RegExp
  checks?: { letters: string; patterns: RegExp[] }
}

function composeLowerPath(path: string): string {
  return path.normalize('NFC').toLowerCase().normalize('NFC')
}

function composedDirectoryEnd(path: string, offset: number): number {
  let end = path.indexOf('/', offset) + 1
  if (!end) {
    return 0
  }
  const next = new RegExp(NEEDS_COMPOSITION, 'g')
  next.lastIndex = end
  while (next.test(path)) {
    const slash = path.indexOf('/', next.lastIndex)
    if (slash === -1) {
      break
    }
    end = slash + 1
    next.lastIndex = end
  }
  return end
}

export function lowerUnicodePath(
  path: string,
  directory?: Directory,
  requiredLetters?: string
): string | null {
  if (directory?.prefix && path.startsWith(directory.prefix)) {
    const tail = path.slice(directory.prefix.length)
    if (requiredLetters && requiredLetters.length >= 3) {
      if (directory.checks?.letters !== requiredLetters) {
        directory.checks = {
          letters: requiredLetters,
          patterns: requiredPathPatterns(requiredLetters, directory.lowerPrefix)
        }
      }
      const [first, second] = directory.checks.patterns
      if ((first && !first.test(tail)) || (second && !second.test(tail))) {
        return null
      }
    }
    return directory.lowerPrefix + lowerQuickOpenPath(tail)
  }
  const slashed = path.includes('\\') ? path.replace(/\\/g, '/') : path
  const offset = slashed.search(NEEDS_COMPOSITION)
  if (offset !== -1) {
    if (directory) {
      directory.needsComposition = true
    }
    const end = directory ? composedDirectoryEnd(slashed, offset) : 0
    if (directory && end) {
      directory.prefix = path.slice(0, end)
      directory.lowerPrefix = composeLowerPath(slashed.slice(0, end))
      directory.checks = undefined
      return directory.lowerPrefix + lowerQuickOpenPath(slashed.slice(end))
    }
    const start = slashed.lastIndexOf('/', offset) + 1
    return start
      ? slashed.slice(0, start).toLowerCase() + composeLowerPath(slashed.slice(start))
      : composeLowerPath(slashed)
  }
  return NEEDS_LATIN1_FOLD.test(slashed) ? slashed.toLowerCase() : slashed
}

export function lowerQuickOpenPath(
  path: string,
  requiredLetters?: undefined,
  directory?: Directory
): string
export function lowerQuickOpenPath(
  path: string,
  requiredLetters: string,
  directory?: Directory
): string | null
export function lowerQuickOpenPath(
  path: string,
  requiredLetters?: string,
  directory?: Directory
): string | null {
  const casePattern = directory?.casePattern
  if (!(casePattern ?? NEEDS_PATH_NORMALIZATION).test(path)) {
    return path
  }
  if (NON_LATIN1.test(path)) {
    return lowerUnicodePath(path, directory, requiredLetters)
  }
  if (casePattern) {
    return path.toLowerCase()
  }
  const lower = path.toLowerCase()
  if (!lower.includes('\\') || directory?.preserveBackslashes) {
    return lower
  }
  if (requiredLetters && !isSubsequence(requiredLetters, lower)) {
    return null
  }
  return lower.replace(/\\/g, '/')
}

function quickOpenFilenameStart(path: string): number {
  const end = path.length - 2
  const slash = path.lastIndexOf('/', end)
  return (path.includes('\\') ? Math.max(slash, path.lastIndexOf('\\', end)) : slash) + 1
}

export function quickOpenFilename(lowerPath: string): string {
  const nameEnd = lowerPath.endsWith('/') ? lowerPath.length - 1 : lowerPath.length
  return lowerPath.slice(lowerPath.lastIndexOf('/', nameEnd - 1) + 1, nameEnd)
}

export function quickOpenStreamFilename(lowerPath: string): string {
  if (!lowerPath.includes('\\')) {
    return quickOpenFilename(lowerPath)
  }
  const last = lowerPath.charCodeAt(lowerPath.length - 1)
  const end = last === 47 || last === 92 ? lowerPath.length - 1 : lowerPath.length
  return lowerPath.slice(quickOpenFilenameStart(lowerPath), end)
}

export function quickOpenFilenameIncludes(
  lowerPath: string,
  query: string,
  lastMatchIndex: number
): boolean {
  let match = lowerPath.indexOf(query, lastMatchIndex + 1 - query.length)
  let separator = '/'
  while (match !== -1) {
    let next = lowerPath.indexOf(separator, match)
    if (next === -1 && separator === '/') {
      separator = '\\'
      next = lowerPath.indexOf(separator, match)
    }
    if (next === -1) {
      return true
    }
    if (next === lowerPath.length - 1) {
      return quickOpenStreamFilename(lowerPath).includes(query)
    }
    match = lowerPath.indexOf(query, next + 1)
  }
  return false
}
