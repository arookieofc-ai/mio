import { isClipboardTextByteLengthOverLimit } from '../clipboard/clipboard-text'
import { refreshMapEntry, setBoundedMapEntry } from '../collections/bounded-collection'
import {
  createQuickOpenTermProgress,
  rankMatchingFilenames,
  scoreQuickOpenTerm,
  selectQuickOpenRanker,
  type QuickOpenIndexedFile,
  type QuickOpenQueryTerm
} from './quick-open-path-score'
import {
  composeQuickOpenText,
  getQuickOpenPathMasks,
  lowerQuickOpenPath,
  quickOpenCharacterMask,
  quickOpenFilename,
  requiredPathPatterns
} from './quick-open-path-text'
import { QuickOpenRankedResults } from './quick-open-ranked-results'

export { composeQuickOpenText }
export type { QuickOpenIndexedFile }
export { NON_ASCII } from './composed-search-text'

export const QUICK_OPEN_RESULT_LIMIT = 50
export const QUICK_OPEN_RECENT_QUERY_LIMIT = 12
export const QUICK_OPEN_QUERY_MAX_BYTES = 2 * 1024
export const QUICK_OPEN_REMOTE_QUERY_MAX_CODE_UNITS = 256
export const QUICK_OPEN_SEARCH_VERSION = 3

export type QuickOpenSearchResult = {
  path: string
  score: number
}

type Listing = readonly QuickOpenIndexedFile[]
const LARGE_LISTING_SIZE = 512
type QueryMatches = {
  terms: readonly QuickOpenQueryTerm[]
  matches: Listing
  filenames?: { prefix: string; matches: Listing }
  progress?: ReturnType<typeof createQuickOpenTermProgress>
}
type Ranking = {
  results: readonly QuickOpenSearchResult[]
  totalCount?: number
  candidates?: QueryMatches
}
const recentRankings = new WeakMap<Listing, Map<string, Ranking>>()

export function prepareQuickOpenFiles(files: readonly string[]): QuickOpenIndexedFile[] {
  const directory = { prefix: '', lowerPrefix: '' }
  return files.map((path, inputIndex) => {
    const lowerPath = lowerQuickOpenPath(path, undefined, directory)
    return { path, lowerPath, lowerFilename: quickOpenFilename(lowerPath), inputIndex }
  })
}

function sameQuickOpenPaths(previous: Listing, paths: readonly string[]): boolean {
  if (previous.length !== paths.length || previous.at(-1)?.path !== paths.at(-1)) {
    return false
  }
  for (let index = 0; index < paths.length; index++) {
    if (previous[index]!.path !== paths[index]) {
      return false
    }
  }
  return true
}

function createQuickOpenFileCache(retention: 'per-listing' | 'latest') {
  let prepared = new WeakMap<readonly string[], Listing>()
  let last: WeakRef<Listing> | undefined
  return (paths: readonly string[]): Listing => {
    const cached = prepared.get(paths)
    if (cached) {
      return cached
    }
    const reusable = paths.length >= LARGE_LISTING_SIZE && typeof WeakRef === 'function'
    const prior = reusable ? last?.deref() : undefined
    const listing = prior && sameQuickOpenPaths(prior, paths) ? prior : prepareQuickOpenFiles(paths)
    if (retention === 'latest') {
      prepared = new WeakMap()
    }
    prepared.set(paths, listing)
    if (reusable && listing !== prior) {
      last = new WeakRef(listing)
    }
    return listing
  }
}

export const getPreparedQuickOpenFiles = createQuickOpenFileCache('per-listing')

export function isQuickOpenQueryTooLarge(
  query: string,
  maxBytes = QUICK_OPEN_QUERY_MAX_BYTES
): boolean {
  return isClipboardTextByteLengthOverLimit(query, maxBytes)
}

export function isQuickOpenRemoteQueryTooLarge(query: string): boolean {
  return query.length > QUICK_OPEN_REMOTE_QUERY_MAX_CODE_UNITS || isQuickOpenQueryTooLarge(query)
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
  const prepare = createQuickOpenFileCache('latest')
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
      ? `${limit}:${query}`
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
  const term = !countAll && key && normalizedQuery.length === 1 ? normalizedQuery[0] : undefined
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
  const ranking: Ranking = byName
    ? { results: byName.results }
    : rankCandidates(normalizedQuery, files, narrowed, limit, masks, required)
  if (key) {
    if (!recent) {
      recent = new Map()
      recentRankings.set(files, recent)
    }
    setBoundedMapEntry(recent, key, ranking, QUICK_OPEN_RECENT_QUERY_LIMIT)
  }
  return ranking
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
  const term = normalizedQuery.length === 1 ? normalizedQuery[0] : undefined
  const rankMatch = selectQuickOpenRanker(normalizedQuery)
  const progress =
    narrowed?.terms.length &&
    term &&
    term.withoutSeparators === undefined &&
    candidates.length >= LARGE_LISTING_SIZE
      ? (narrowed.progress ?? createQuickOpenTermProgress(candidates.length))
      : undefined
  for (let index = 0; index < candidates.length; index++) {
    if (masks && (masks[index]! & required) !== required) {
      continue
    }
    const file = candidates[index]!
    if (!matches) {
      results.add(file.path, 0, file.inputIndex)
    } else if (progress && term) {
      const score = scoreQuickOpenTerm(term.text, file, progress, index, matches.length)
      if (score !== null) {
        matches.push(file)
        results.add(file.path, score, file.inputIndex)
      }
    } else if (rankMatch(normalizedQuery, file, file.inputIndex, results)) {
      matches.push(file)
    }
  }
  const matched = { terms: normalizedQuery, matches: matches ?? files }
  if (progress && term && matched.matches.length >= LARGE_LISTING_SIZE) {
    progress.prefixLength = term.text.length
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

/** True when every earlier term is a prefix of some new term, so new matches are a subset. */
function narrowsQuickOpenQuery(
  previous: readonly QuickOpenQueryTerm[],
  next: readonly QuickOpenQueryTerm[]
): boolean {
  return previous.every(({ text }) => next.some((term) => term.text.startsWith(text)))
}

export class QuickOpenPathRanker {
  private readonly normalizedQuery: readonly QuickOpenQueryTerm[] | null
  private readonly rankMatch: ReturnType<typeof selectQuickOpenRanker>
  private readonly requiredLetters: string
  private readonly firstPattern: RegExp | undefined
  private readonly secondPattern: RegExp | undefined
  private readonly directory = { prefix: '', lowerPrefix: '' }
  private readonly retained: QuickOpenRankedResults
  private inputIndex = 0
  private matchCount = 0

  constructor(query: string, limit: number) {
    this.retained = new QuickOpenRankedResults(limit)
    this.normalizedQuery =
      limit <= 0 || isQuickOpenQueryTooLarge(query) ? null : normalizeQuickOpenQuery(query)
    this.rankMatch = selectQuickOpenRanker(this.normalizedQuery)
    const first = this.normalizedQuery?.[0]
    this.requiredLetters = (first?.withoutSeparators ?? first?.text ?? '').replaceAll('/', '')
    ;[this.firstPattern, this.secondPattern] = requiredPathPatterns(this.requiredLetters)
  }

  consider(path: string): void {
    if (this.normalizedQuery === null) {
      return
    }
    const inputIndex = this.inputIndex++
    if (this.normalizedQuery.length) {
      if (
        (this.firstPattern && !this.firstPattern.test(path)) ||
        (this.secondPattern && !this.secondPattern.test(path))
      ) {
        return
      }
      const lowerPath = lowerQuickOpenPath(path, this.requiredLetters, this.directory)
      if (
        lowerPath === null ||
        !this.rankMatch(this.normalizedQuery, { path, lowerPath }, inputIndex, this.retained)
      ) {
        return
      }
    } else {
      this.retained.add(path, 0, inputIndex)
    }
    this.matchCount++
  }

  result(): { paths: string[]; totalCount: number } {
    return {
      paths: this.retained.sorted().map((result) => result.path),
      totalCount: this.matchCount
    }
  }
}

function normalizeQuickOpenQuery(query: string): readonly QuickOpenQueryTerm[] {
  const lowerQuery = composeQuickOpenText(query.trim().replace(/\\/g, '/').toLowerCase())
  const terms = [...new Set(lowerQuery.split(/\s+/))].filter(Boolean).sort()
  return terms.map((text) => ({
    text,
    withoutSeparators:
      text.includes('-') || text.includes('_') ? text.replace(/[-_]/g, '') : undefined
  }))
}
