const NON_LATIN1 = /[\u0100-\uffff]/
const LATIN1_UPPER_OR_BACKSLASH = /[A-Z\\\u00c0-\u00d6\u00d8-\u00de]/
const OUTSIDE_LATIN1_AND_PRECOMPOSED_CJK =
  '\u0100-\u3040\u3097-\u30a0\u30fb\u30fd-\u33ff\u4dc0-\u4dff\ua000-\uabff\ud7a4-\uffff'
const NEEDS_COMPOSITION =
  /[^\x20-\xff\u3041-\u3096\u30a1-\u30fa\u30fc\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7a3]/

const rarestFirst = Array.from('0123456789zxqjkgbvpywfmucldrhsnioate', (letter) => ({
  letter,
  pattern: new RegExp(`[${letter}${letter.toUpperCase()}${OUTSIDE_LATIN1_AND_PRECOMPOSED_CJK}]`)
}))

export function requiredPathPatterns(letters: string, covered = ''): RegExp[] {
  const patterns: RegExp[] = []
  if (letters.length >= 3) {
    for (const { letter, pattern } of rarestFirst) {
      if (letters.includes(letter) && !covered.includes(letter)) {
        patterns.push(pattern)
        if (patterns.length === 2) {
          break
        }
      }
    }
  }
  return patterns
}

export function composeQuickOpenText(text: string): string {
  return NON_LATIN1.test(text) ? text.normalize('NFC') : text
}

export function hasStableQuickOpenOffsets(path: string): boolean {
  return !NON_LATIN1.test(path) || !NEEDS_COMPOSITION.test(path)
}

export function quickOpenCharacterMask(text: string): number {
  let mask = 0
  for (let index = 0; index < text.length; index++) {
    mask |= 1 << (text.charCodeAt(index) & 31)
  }
  return mask
}

type LowerPaths = readonly { lowerPath: string }[]
const pathMasks = new WeakMap<LowerPaths, Int32Array>()

export function getQuickOpenPathMasks(files: LowerPaths): Int32Array {
  let masks = pathMasks.get(files)
  if (!masks) {
    masks = new Int32Array(files.length)
    for (let index = 0; index < files.length; index++) {
      masks[index] = quickOpenCharacterMask(files[index]!.lowerPath)
    }
    pathMasks.set(files, masks)
  }
  return masks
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

function lowerUnicodePath(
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
  return LATIN1_UPPER_OR_BACKSLASH.test(slashed) ? slashed.toLowerCase() : slashed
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
  if (NON_LATIN1.test(path)) {
    return lowerUnicodePath(path, directory, requiredLetters)
  }
  if (!LATIN1_UPPER_OR_BACKSLASH.test(path)) {
    return path
  }
  const lower = path.toLowerCase()
  if (!lower.includes('\\')) {
    return lower
  }
  if (requiredLetters && !isSubsequence(requiredLetters, lower)) {
    return null
  }
  return lower.replace(/\\/g, '/')
}

export function quickOpenFilename(lowerPath: string): string {
  const nameEnd = lowerPath.endsWith('/') ? lowerPath.length - 1 : lowerPath.length
  return lowerPath.slice(lowerPath.lastIndexOf('/', nameEnd - 1) + 1, nameEnd)
}

export function quickOpenFilenameIncludes(
  lowerPath: string,
  query: string,
  lastMatchIndex: number
): boolean {
  const first = lowerPath.indexOf(query, lastMatchIndex + 1 - query.length)
  if (first === -1) {
    return false
  }
  return !lowerPath.includes('/', first) || quickOpenFilename(lowerPath).includes(query)
}
