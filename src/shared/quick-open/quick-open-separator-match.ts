export const VIRTUAL_SEPARATOR_COST = 2

export function limitSeparatorRuns(query: string, path: string): string {
  const physicalCount = path.match(/[-_ ]/g)?.length ?? 0
  const maxRun = physicalCount + 1
  return query.replace(/[-_]{2,}/g, (run) => run.slice(0, maxRun))
}

export function matchesQuickOpenCharacter(expected: string, actual: string): boolean {
  return (
    expected === actual ||
    ((expected === '-' || expected === '_') && (actual === '-' || actual === '_' || actual === ' '))
  )
}

export function matchQuickOpenSeparatorAlternatives(
  query: string,
  path: string,
  boundaries: ReadonlySet<number> | undefined
): number | null {
  if (!boundaries?.size && !/[-_ ]/.test(path)) {
    return null
  }
  if (!query.length) {
    return 0
  }
  const bestScoreMinusEnd = new Float64Array(query.length).fill(Infinity)
  let score = Infinity
  for (let position = 0; position < path.length; position++) {
    const end = position + 1
    const bonus = position > 0 && '/.-_'.includes(path[position - 1]) ? 5 : 0
    const atBoundary = end < path.length && boundaries?.has(end)
    let prefixCost = 0
    let endingHere = Infinity
    for (let index = 0; index < query.length; index++) {
      const expected = query[index]
      const physical = matchesQuickOpenCharacter(expected, path[position])
        ? prefixCost - bonus
        : Infinity
      endingHere =
        atBoundary && (expected === '-' || expected === '_')
          ? Math.min(physical, endingHere + VIRTUAL_SEPARATOR_COST)
          : physical
      const previous = bestScoreMinusEnd[index]
      if (endingHere === Infinity && previous === Infinity) {
        break
      }
      prefixCost = previous + position
      bestScoreMinusEnd[index] = Math.min(previous, endingHere - end)
    }
    score = Math.min(score, endingHere)
  }
  return Number.isFinite(score) ? score : null
}

/** Whether `filename` contains `query` with any of -, _ or space standing in for each separator. */
export function filenameContainsSeparatorVariant(filename: string, query: string): boolean {
  for (let start = 0; start <= filename.length - query.length; start++) {
    let offset = 0
    while (offset < query.length) {
      if (!matchesQuickOpenCharacter(query[offset], filename[start + offset])) {
        break
      }
      offset++
    }
    if (offset === query.length) {
      return true
    }
  }
  return false
}

/**
 * Where `query` ends as a prefix of `filename` from `start` when `-`, `_` and ` ` after the first
 * matched character are skipped, past any trailing separators; -1 when it is not a prefix.
 * Walks indexes so no stripped copy is made.
 */
export function separatorEquivalentPrefixEnd(
  filename: string,
  query: string,
  start: number
): number {
  let qi = 0
  for (let fi = start; fi <= filename.length; fi++) {
    // charCodeAt is NaN at the end, so the last step always returns.
    const code = filename.charCodeAt(fi)
    if (qi > 0 && (code === 45 || code === 95 || code === 32)) {
      continue
    }
    if (qi === query.length) {
      return fi
    }
    if (code !== query.charCodeAt(qi)) {
      return -1
    }
    qi++
  }
  return -1
}
