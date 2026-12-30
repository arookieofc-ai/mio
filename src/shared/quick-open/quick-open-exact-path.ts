import type { QuickOpenIndexedFile } from './quick-open-path-score'

export const QUICK_OPEN_EXACT_PATH_SCORE = Number.MIN_SAFE_INTEGER

type QuickOpenSearchResult = {
  path: string
  score: number
}

export function promoteExactQuickOpenPath(
  query: string,
  files: readonly QuickOpenIndexedFile[],
  ranked: QuickOpenSearchResult[]
): QuickOpenSearchResult[] {
  if (query.trim().split(/\s+/).length < 2 || !/[\\/]/.test(query)) {
    return ranked
  }
  const exactPath = query
    .trim()
    .replace(/\\/g, '/')
    .toLowerCase()
    .replace(/^(?:\.\/)+(?!$)/, '')
  const exact = files.find((file) => file.lowerPath === exactPath)
  if (!exact) {
    return ranked
  }
  return [
    { path: exact.path, score: QUICK_OPEN_EXACT_PATH_SCORE },
    ...ranked.filter((item) => item.path !== exact.path)
  ]
}
