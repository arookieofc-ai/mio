import type { QuickOpenSearchPath } from './quick-open-path-score'
import { hasStableQuickOpenOffsets } from './quick-open-path-text'

const isUpper = (code: number): boolean => code >= 65 && code <= 90
const isLower = (code: number): boolean => code >= 97 && code <= 122

const cachedBoundaries = new WeakMap<QuickOpenSearchPath, ReadonlySet<number> | null>()

export function getIdentifierBoundaries(
  file: QuickOpenSearchPath
): ReadonlySet<number> | undefined {
  if (file.path === file.lowerPath) {
    return undefined
  }
  const indexed = file.lowerFilename !== undefined
  const cached = indexed ? cachedBoundaries.get(file) : undefined
  if (cached !== undefined) {
    return cached ?? undefined
  }
  const stable = hasStableQuickOpenOffsets(file.path)
  const path = stable ? file.path : file.path.replace(/\\/g, '/').normalize('NFC')
  if (!/[A-Z]/.test(path)) {
    return undefined
  }
  const boundaries = identifierBoundaries(path, stable)
  if (indexed) {
    cachedBoundaries.set(file, boundaries ?? null)
  }
  return boundaries
}

function identifierBoundaries(searchPath: string, stable: boolean): Set<number> | undefined {
  let boundaries: Set<number> | undefined
  let extra = 0
  for (let index = 0; index < searchPath.length; index++) {
    const code = searchPath.charCodeAt(index)
    if (code > 0xff && !stable) {
      extra += searchPath[index].toLowerCase().length - 1
    }
    if (!isUpper(code) || index === 0) {
      continue
    }
    const previous = searchPath.charCodeAt(index - 1)
    if (
      isLower(previous) ||
      (previous >= 48 && previous <= 57) ||
      (isUpper(previous) && isLower(searchPath.charCodeAt(index + 1)))
    ) {
      ;(boundaries ??= new Set()).add(index + extra)
    }
  }
  return boundaries
}
