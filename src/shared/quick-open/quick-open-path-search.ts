import { isClipboardTextByteLengthOverLimit } from '../clipboard/clipboard-text'
import { refreshMapEntry, setBoundedMapEntry } from '../collections/bounded-collection'
import { NON_ASCII } from './composed-search-text'
import {
  createQuickOpenFileCache,
  getQuickOpenPathMasks,
  prepareQuickOpenProgress,
  QUICK_OPEN_LARGE_LISTING_SIZE,
  rankMatchingFilenames,
  rankQuickOpenListingEdit,
  type QuickOpenListing as Listing,
  type QuickOpenListingProgress,
  type QuickOpenRanking
} from './quick-open-file-index'
import {
  rankQuickOpenLetter,
  scoreQuickOpenTerm,
  selectQuickOpenRanker,
  type QuickOpenIndexedFile
} from './quick-open-path-score'
import {
  composeQuickOpenText,
  createQuickOpenStreamQuery,
  lowerQuickOpenPath,
  lowerUnicodePath,
  narrowsQuickOpenQuery,
  NON_LATIN1,
  normalizeQuickOpenQuery,
  quickOpenCharacterMask,
  type QuickOpenQueryTerm
} from './quick-open-path-text'
import { QuickOpenRankedResults } from './quick-open-ranked-results'

export { composeQuickOpenText, NON_ASCII, type QuickOpenIndexedFile }
export { prepareQuickOpenFiles } from './quick-open-file-index'

export const QUICK_OPEN_RESULT_LIMIT = 50
export const QUICK_OPEN_RECENT_QUERY_LIMIT = 12
export const QUICK_OPEN_QUERY_MAX_BYTES = 2 * 1024
export const QUICK_OPEN_REMOTE_QUERY_MAX_CODE_UNITS = 256
export const QUICK_OPEN_SEARCH_VERSION = 3

export type QuickOpenSearchResult = {
  path: string
  score: number
}

type QueryMatches = {
  terms: readonly QuickOpenQueryTerm[]
  matches: Listing
  filenames?: { prefix: string; matches: Listing }
  progress?: QuickOpenListingProgress
}
type Ranking = QuickOpenRanking & { candidates?: QueryMatches }
const recentRankings = new WeakMap<Listing, Map<string, Ranking>>()

export const getPreparedQuickOpenFiles = createQuickOpenFileCache(
  'per-listing',
  QUICK_OPEN_RESULT_LIMIT
)

export function isQuickOpenQueryTooLarge(
  query: string,
  maxBytes = QUICK_OPEN_QUERY_MAX_BYTES
): boolean {
  return isClipboardTextByteLengthOverLimit(query, maxBytes)
}

export function isQuickOpenRemoteQueryTooLarge(query: string): boolean {
  return query.length > QUICK_OPEN_REMOTE_QUERY_MAX_CODE_UNITS || isQuickOpenQueryTooLarge(query)
}

export function quickOpenRankingKey(query: string, limit: number): string {
  const text =
    /[A-Z\s\\]/.test(query) && !NON_ASCII.test(query)
      ? normalizeQuickOpenQuery(query)
          .map((term) => term.text)
          .join(' ')
      : query
  return `${limit}:${text}`
}

// Typing extends a query, and every term match is a greedy prefix walk, so a longer term can only
// match a subset of a shorter term's files. Rescore just those instead of the whole listing.
const lastMatches = new WeakMap<Listing, QueryMatches>()

export function rankQuickOpenFiles(
  query: string,
  files: readonly QuickOpenIndexedFile[],
  limit = QUICK_OPEN_RESULT_LIMIT
): QuickOpenSearchResult[] {
  return rankListing(query, files, limit).results.map(({ path, score }) => ({ path, score }))
}

export function createQuickOpenInventoryRanker() {
  const prepare = createQuickOpenFileCache('latest', QUICK_OPEN_RESULT_LIMIT)
  return (query: string, paths: readonly string[], limit: number) => {
    const { results, totalCount } = rankListing(query, prepare(paths), limit, true)
    return { paths: results.map((result) => result.path), totalCount }
  }
}

function rankListing(query: string, files: Listing, limit: number): Ranking
function rankListing(
  query: string,
  files: Listing,
  limit: number,
  countAll: true
): Ranking & { totalCount: number }
function rankListing(query: string, files: Listing, limit: number, countAll = false): Ranking {
  if (limit <= 0 || isQuickOpenQueryTooLarge(query)) {
    return { results: [], totalCount: 0 }
  }

  const key =
    files.length > QUICK_OPEN_RESULT_LIMIT && limit <= QUICK_OPEN_RESULT_LIMIT
      ? quickOpenRankingKey(query, limit)
      : undefined
  let recent = recentRankings.get(files)
  if (key && recent) {
    const cached = refreshMapEntry(recent, key)
    if (cached && (!countAll || cached.totalCount !== undefined)) {
      if (cached.candidates) {
        lastMatches.set(files, cached.candidates)
      }
      return cached
    }
  }

  const normalizedQuery = normalizeQuickOpenQuery(query)
  const updated = key
    ? rankQuickOpenListingEdit(files, normalizedQuery, limit, (previous) =>
        recentRankings.get(previous)?.get(key)
      )
    : undefined
  const ranking =
    updated && (!countAll || updated.totalCount !== undefined)
      ? updated
      : rankQuery(normalizedQuery, files, limit, !countAll && key !== undefined)
  if (key) {
    if (!recent) {
      recent = new Map()
      recentRankings.set(files, recent)
    }
    setBoundedMapEntry(recent, key, ranking, QUICK_OPEN_RECENT_QUERY_LIMIT)
  }
  return ranking
}

function rankQuery(
  normalizedQuery: readonly QuickOpenQueryTerm[],
  files: Listing,
  limit: number,
  allowFilenameOnly: boolean
): Ranking {
  const previous = lastMatches.get(files)
  const narrowed =
    previous && narrowsQuickOpenQuery(previous.terms, normalizedQuery) ? previous : undefined
  const candidates = narrowed?.matches ?? files
  let required = 0
  if (candidates === files && previous?.terms.length && files.length > QUICK_OPEN_RESULT_LIMIT) {
    for (const term of normalizedQuery) {
      required |= quickOpenCharacterMask(term.withoutSeparators ?? term.text)
    }
  }
  const masks = (required & (required - 1)) !== 0 ? getQuickOpenPathMasks(files) : undefined
  const term = allowFilenameOnly && normalizedQuery.length === 1 ? normalizedQuery[0] : undefined
  const filenames = narrowed?.filenames
  const byName =
    term && (masks || candidates !== files)
      ? rankMatchingFilenames(
          term,
          filenames && term.text.startsWith(filenames.prefix) ? filenames.matches : candidates,
          limit,
          masks,
          required
        )
      : undefined
  if (byName?.filenames && narrowed) {
    lastMatches.set(files, { ...narrowed, filenames: byName.filenames })
  }
  return byName
    ? { results: byName.results }
    : rankCandidates(normalizedQuery, files, narrowed, limit, masks, required)
}

function rankCandidates(
  normalizedQuery: readonly QuickOpenQueryTerm[],
  files: Listing,
  narrowed: QueryMatches | undefined,
  limit: number,
  masks: Int32Array | undefined,
  required: number
): Ranking & { totalCount: number } {
  const results = new QuickOpenRankedResults(limit)
  const candidates = narrowed?.matches ?? files
  const matches: QuickOpenIndexedFile[] | undefined = normalizedQuery.length ? [] : undefined
  const rankMatch = selectQuickOpenRanker(normalizedQuery)
  const progress =
    narrowed?.terms.length && candidates.length >= QUICK_OPEN_LARGE_LISTING_SIZE
      ? prepareQuickOpenProgress(normalizedQuery, narrowed)
      : undefined
  const fixed = progress?.cursor.prefixLength ? undefined : progress?.fixed
  for (let index = 0; index < candidates.length; index++) {
    if (masks && (masks[index]! & required) !== required) {
      continue
    }
    const file = candidates[index]!
    if (!matches) {
      results.add(file.path, 0, file.inputIndex)
    } else if (progress) {
      const target = matches.length
      const { text, cursor } = progress
      let score = scoreQuickOpenTerm(text, file, cursor, index, target)
      if (score === null) {
        continue
      }
      if (fixed !== undefined) {
        const fixedScore = scoreQuickOpenTerm(fixed, file)
        if (fixedScore === null) {
          continue
        }
        cursor.scores[target] = cursor.scores[target]! + fixedScore
        score += fixedScore
      }
      matches.push(file)
      results.add(file.path, score, file.inputIndex)
    } else if (rankMatch(normalizedQuery, file, file.inputIndex, results)) {
      matches.push(file)
    }
  }
  const matched = { terms: normalizedQuery, matches: matches ?? files }
  if (progress && matched.matches.length >= QUICK_OPEN_LARGE_LISTING_SIZE) {
    progress.cursor.prefixLength = progress.text.length
    lastMatches.set(files, { ...matched, progress })
  } else {
    lastMatches.set(files, matched)
  }
  return {
    results: results.sorted(),
    totalCount: matched.matches.length,
    candidates:
      matched.matches.length * QUICK_OPEN_RECENT_QUERY_LIMIT <= files.length ? matched : undefined
  }
}

export class QuickOpenPathRanker {
  private readonly normalizedQuery: readonly QuickOpenQueryTerm[] | null
  private readonly rankMatch: ReturnType<typeof selectQuickOpenRanker>
  private readonly stream
  private readonly retained: QuickOpenRankedResults
  private inputIndex = 0
  private matchCount = 0

  constructor(query: string, limit: number) {
    this.retained = new QuickOpenRankedResults(limit)
    this.normalizedQuery =
      limit <= 0 || isQuickOpenQueryTooLarge(query) ? null : normalizeQuickOpenQuery(query)
    this.rankMatch = selectQuickOpenRanker(this.normalizedQuery, 'stream')
    this.stream = createQuickOpenStreamQuery(this.normalizedQuery)
  }

  narrows(previous: string): boolean {
    return (
      this.normalizedQuery !== null &&
      narrowsQuickOpenQuery(normalizeQuickOpenQuery(previous), this.normalizedQuery)
    )
  }

  consider(path: string): boolean {
    if (!this.normalizedQuery?.length) {
      return this.considerPrepared(path, path)
    }
    const { letter, requiredLetters, patterns, directory } = this.stream
    if (letter && !NON_LATIN1.test(path)) {
      if (!rankQuickOpenLetter(letter, path, this.inputIndex++, this.retained)) {
        return false
      }
      this.matchCount++
      return true
    }
    if (
      patterns[0] &&
      this.matchCount * 3 <= this.inputIndex &&
      (!patterns[0].test(path) ||
        (patterns[1] && !patterns[1].test(path)) ||
        (patterns[2] && !patterns[2].test(path)))
    ) {
      this.inputIndex++
      return false
    }
    const lowerPath = letter
      ? lowerUnicodePath(path, directory)
      : lowerQuickOpenPath(path, requiredLetters, directory)
    return this.considerPrepared(path, lowerPath)
  }

  considerPrepared(path: string, lowerPath: string | null): boolean {
    const terms = this.normalizedQuery
    if (!terms) {
      return false
    }
    const inputIndex = this.inputIndex++
    if (!terms.length) {
      this.retained.add(path, 0, inputIndex)
    } else if (
      lowerPath === null ||
      !this.rankMatch(terms, { path, lowerPath }, inputIndex, this.retained)
    ) {
      return false
    }
    this.matchCount++
    return true
  }

  result(): { paths: string[]; totalCount: number } {
    return {
      paths: this.retained.sorted().map((result) => result.path),
      totalCount: this.matchCount
    }
  }
}
