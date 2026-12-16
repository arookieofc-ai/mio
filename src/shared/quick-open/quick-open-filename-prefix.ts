import { separatorEquivalentPrefixEnd } from './quick-open-separator-match'

export const FILENAME_BONUS = 100
const MAX_FILENAME_PREFIX_BONUS = 100
export const MAX_FILENAME_MATCH_BONUS = FILENAME_BONUS + MAX_FILENAME_PREFIX_BONUS

/**
 * An exact filename or `query.ext` scores 100, any other filename prefix 50. The name starts after
 * one leading `.` unless the query starts with one, so `env` is exact for `.env`.
 */
function filenamePrefixBonus(
  filename: string,
  query: string,
  queryWithoutSeparators: string | undefined
): number {
  const nameStart = filename.charCodeAt(0) === 46 && query.charCodeAt(0) !== 46 ? 1 : 0
  let prefixEnd = -1
  if (queryWithoutSeparators === undefined) {
    prefixEnd = filename.startsWith(query, nameStart) ? nameStart + query.length : -1
  } else if (queryWithoutSeparators !== '') {
    // A separator-only query gets no bonus, so literal separators rank above their substitutes.
    prefixEnd = separatorEquivalentPrefixEnd(filename, queryWithoutSeparators, nameStart)
  }
  if (prefixEnd === -1) {
    return 0
  }
  return prefixEnd === filename.length || filename.lastIndexOf('.') === prefixEnd ? 100 : 50
}

export function filenameMatchBonus(
  filename: string,
  query: string,
  queryWithoutSeparators?: string
): number {
  return FILENAME_BONUS + filenamePrefixBonus(filename, query, queryWithoutSeparators)
}
