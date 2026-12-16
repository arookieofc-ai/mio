import {
  FILENAME_BONUS,
  filenameMatchBonus,
  MAX_FILENAME_MATCH_BONUS
} from './quick-open-filename-prefix'
import { getIdentifierBoundaries } from './quick-open-identifier-boundaries'
import {
  type createQuickOpenTermProgress,
  type QuickOpenQueryTerm,
  isSubsequence,
  matchQuickOpenTerm,
  quickOpenFilename,
  quickOpenFilenameIncludes,
  quickOpenStreamFilename,
  WORD_START_BONUS,
  wordStartBonus
} from './quick-open-path-text'
import type { QuickOpenRankedResults } from './quick-open-ranked-results'
import {
  filenameContainsSeparatorVariant,
  limitSeparatorRuns,
  matchQuickOpenSeparatorAlternatives,
  matchesQuickOpenCharacter,
  VIRTUAL_SEPARATOR_COST
} from './quick-open-separator-match'

export type QuickOpenSearchPath = {
  path: string
  lowerPath: string
  lowerFilename?: string
}

export type QuickOpenIndexedFile = Readonly<Required<QuickOpenSearchPath> & { inputIndex: number }>

export function selectQuickOpenRanker(
  terms: readonly QuickOpenQueryTerm[] | null,
  mode: 'listing' | 'stream' = 'listing'
) {
  if (terms?.length === 1 && terms[0]!.withoutSeparators === undefined) {
    return mode === 'stream' && terms[0]!.text.includes('/') ? rankPathTerm : rankSingleTerm
  }
  return terms &&
    terms.length > 1 &&
    terms.every(
      ({ text, withoutSeparators }) => text.length === 1 && withoutSeparators === undefined
    )
    ? rankSingleCharacterTerms
    : rankQuickOpenMatch
}

export function rankQuickOpenLetter(
  letter: { lower: string; upper: string },
  path: string,
  inputIndex: number,
  results: QuickOpenRankedResults
): boolean {
  const lower = path.indexOf(letter.lower)
  const upper = path.indexOf(letter.upper)
  const position = lower === -1 ? upper : upper === -1 ? lower : Math.min(lower, upper)
  if (position === -1) {
    return false
  }
  const score = 0 - wordStartBonus(path, position)
  if (!results.filledBelow(score - MAX_FILENAME_MATCH_BONUS)) {
    const filename = quickOpenStreamFilename(path)
    let bonus = 0
    if (filename.includes(letter.lower) || filename.includes(letter.upper)) {
      const first = filename[filename.charCodeAt(0) === 46 ? 1 : 0]
      bonus = filenameMatchBonus(filename, first === letter.upper ? letter.upper : letter.lower)
    }
    results.add(path, score - bonus, inputIndex)
  }
  return true
}

function rankPathTerm(
  terms: readonly QuickOpenQueryTerm[],
  file: QuickOpenSearchPath,
  inputIndex: number,
  results: QuickOpenRankedResults
): boolean {
  const match = matchQuickOpenTerm(terms[0]!.text, file.lowerPath)
  if (!match) {
    return false
  }
  results.add(file.path, match.score, inputIndex)
  return true
}

function rankSingleTerm(
  terms: readonly QuickOpenQueryTerm[],
  file: QuickOpenSearchPath,
  inputIndex: number,
  results: QuickOpenRankedResults
): boolean {
  const query = terms[0]!.text
  const match = matchQuickOpenTerm(query, file.lowerPath)
  if (!match) {
    return false
  }
  if (!results.filledBelow(match.score - MAX_FILENAME_MATCH_BONUS)) {
    results.add(file.path, match.score - filenameBonus(file, query, match.last), inputIndex)
  }
  return true
}

function rankQuickOpenMatch(
  terms: readonly QuickOpenQueryTerm[],
  file: QuickOpenSearchPath,
  inputIndex: number,
  results: QuickOpenRankedResults
): boolean {
  const score = scoreQuickOpenTerms(terms, file)
  if (score === null) {
    return false
  }
  results.add(file.path, score, inputIndex)
  return true
}

function rankSingleCharacterTerms(
  terms: readonly QuickOpenQueryTerm[],
  file: QuickOpenSearchPath,
  inputIndex: number,
  results: QuickOpenRankedResults
): boolean {
  const { lowerPath } = file
  let score = 0
  for (const { text } of terms) {
    const position = lowerPath.indexOf(text)
    if (position === -1) {
      return false
    }
    score -= wordStartBonus(lowerPath, position)
  }
  if (results.filledBelow(score - MAX_FILENAME_MATCH_BONUS * terms.length)) {
    return true
  }
  const filename = file.lowerFilename ?? quickOpenStreamFilename(lowerPath)
  if (
    results.filledBelow(score - FILENAME_BONUS * terms.length) &&
    filename.charCodeAt(0) !== 46 &&
    !terms.some(({ text }) => text === filename[0])
  ) {
    return true
  }
  for (const { text } of terms) {
    if (filename.includes(text)) {
      score -= filenameMatchBonus(filename, text)
    }
  }
  results.add(file.path, score, inputIndex)
  return true
}

function filenameBonus(file: QuickOpenSearchPath, query: string, last: number): number {
  const matched =
    file.lowerFilename?.includes(query) ?? quickOpenFilenameIncludes(file.lowerPath, query, last)
  if (!matched) {
    return 0
  }
  const filename = file.lowerFilename ?? quickOpenStreamFilename(file.lowerPath)
  return filenameMatchBonus(filename, query)
}

export function scoreQuickOpenTerm(
  query: string,
  file: QuickOpenSearchPath,
  progress?: ReturnType<typeof createQuickOpenTermProgress>,
  sourceIndex = 0,
  matchIndex = 0
): number | null {
  const match = matchQuickOpenTerm(query, file.lowerPath, progress, sourceIndex)
  if (!match) {
    return null
  }
  const { score, last } = match
  const checkFilename = !progress?.prefixLength || progress.inFilename[sourceIndex] === 1
  const bonus = checkFilename ? filenameBonus(file, query, last) : 0
  if (progress) {
    progress.positions[matchIndex] = last
    progress.scores[matchIndex] = score
    progress.inFilename[matchIndex] = Number(bonus > 0)
  }
  return score - bonus
}

export function scoreQuickOpenTerms(
  terms: readonly QuickOpenQueryTerm[],
  file: QuickOpenSearchPath
): number | null {
  let score = 0
  for (const { text: term, withoutSeparators } of terms) {
    if (withoutSeparators !== undefined && !isSubsequence(withoutSeparators, file.lowerPath)) {
      return null
    }
    let termScore = scoreQuickOpenTerm(term, file)
    if (termScore === null && withoutSeparators !== undefined) {
      const boundaries = getIdentifierBoundaries(file)
      let query = term
      if (term.length > file.lowerPath.length) {
        if (!boundaries) {
          return null
        }
        query = limitSeparatorRuns(term, file.lowerPath)
      }
      let fallback = scoreSeparatorMatch(query, file, withoutSeparators, boundaries)
      if (
        fallback === null &&
        boundaries &&
        canMatchSeparatorAtBoundary(query, file.lowerPath, boundaries)
      ) {
        const filenameStart = file.lowerPath.lastIndexOf('/', file.lowerPath.length - 2) + 1
        const parentStart = file.lowerPath.lastIndexOf('/', filenameStart - 2) + 1
        fallback =
          scoreSeparatorMatch(query, file, withoutSeparators, boundaries, filenameStart) ??
          scoreSeparatorMatch(query, file, withoutSeparators, boundaries, parentStart) ??
          matchQuickOpenSeparatorAlternatives(query, file.lowerPath, boundaries)
      }
      if (fallback === null) {
        return null
      }
      termScore = fallback + 10 + (term.length - query.length) * VIRTUAL_SEPARATOR_COST
    }
    if (termScore === null) {
      return null
    }
    score += termScore
  }
  return score
}

function canMatchSeparatorAtBoundary(
  query: string,
  path: string,
  boundaries: ReadonlySet<number>
): boolean {
  for (let index = 1; index < query.length; index++) {
    if (query[index] !== '-' && query[index] !== '_') {
      continue
    }
    const previous = query[index - 1]
    for (const position of boundaries) {
      if (matchesQuickOpenCharacter(previous, path[position - 1])) {
        return true
      }
    }
  }
  return false
}

function scoreSeparatorMatch(
  query: string,
  file: QuickOpenSearchPath,
  queryWithoutSeparators: string,
  boundaries?: ReadonlySet<number>,
  searchStart = 0
): number | null {
  const { lowerPath } = file
  const separator = /[-_ ]/g
  let qi = 0
  let score = 0
  let lastMatchIdx = -1

  while (qi < query.length) {
    const next = lastMatchIdx === -1 ? searchStart : lastMatchIdx + 1
    let ti: number
    if (query[qi] === '-' || query[qi] === '_') {
      separator.lastIndex = next
      ti = separator.test(lowerPath) ? separator.lastIndex - 1 : -1
      if (lastMatchIdx >= 0 && ti !== next && boundaries?.has(next)) {
        score += VIRTUAL_SEPARATOR_COST
        qi++
        continue
      }
    } else {
      ti = lowerPath.indexOf(query[qi], next)
    }
    if (ti === -1) {
      return null
    }
    const gap = lastMatchIdx === -1 ? 0 : ti - lastMatchIdx - 1
    score += gap
    const before = ti > 0 ? lowerPath.charCodeAt(ti - 1) : 0
    if (before === 47 || before === 46 || before === 45 || before === 95) {
      score -= WORD_START_BONUS
    }
    lastMatchIdx = ti
    qi++
  }

  const filename = file.lowerFilename ?? quickOpenFilename(lowerPath)
  if (
    filenameContainsSeparatorVariant(filename, query) ||
    filename.includes(queryWithoutSeparators)
  ) {
    score -= filenameMatchBonus(filename, query, queryWithoutSeparators)
  }
  return score
}
