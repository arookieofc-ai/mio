import { isClipboardTextByteLengthOverLimit } from '../clipboard/clipboard-text'
import {
  rankQuickOpenLetter,
  selectQuickOpenRanker,
  type QuickOpenIndexedFile
} from './quick-open-path-score'
import {
  createQuickOpenStreamQuery,
  lowerQuickOpenPath,
  lowerUnicodePath,
  narrowsQuickOpenQuery,
  NON_LATIN1,
  normalizeQuickOpenQuery,
  type QuickOpenQueryTerm
} from './quick-open-path-text'
import { QuickOpenRankedResults } from './quick-open-ranked-results'

export const QUICK_OPEN_QUERY_MAX_BYTES = 2 * 1024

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
      limit <= 0 || isClipboardTextByteLengthOverLimit(query, QUICK_OPEN_QUERY_MAX_BYTES)
        ? null
        : normalizeQuickOpenQuery(query)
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
      !this.rankMatch(terms, { path, lowerPath } as QuickOpenIndexedFile, inputIndex, this.retained)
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
