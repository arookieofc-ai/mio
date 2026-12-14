import { isClipboardTextByteLengthOverLimit } from '../../../../../../shared/clipboard/clipboard-text'
import type { PaletteDocument } from '../../../../../../shared/palette-match/palette-document'
import type { PaletteSurfaceSearchResult } from '../../../../../../shared/palette-match/palette-surface-search-result'
import {
  comparePaletteTabResults,
  isOmniboxPaletteTabFieldAllowed,
  matchPaletteTabDocument,
  preparePaletteTabQuery,
  type PaletteTabMatch
} from '../../../../../../shared/palette-match/tab-match'

export const OPEN_TAB_PALETTE_QUERY_MAX_BYTES = 2 * 1024

export function searchOpenTabPalette<
  Entry extends { document: PaletteDocument },
  Result extends PaletteSurfaceSearchResult
>(
  entries: readonly Entry[],
  query: string,
  options: { fieldMode?: 'all' | 'omnibox' },
  compareUnranked: (left: NoInfer<Result>, right: NoInfer<Result>) => number,
  project: (entry: Entry, match: PaletteTabMatch | null) => Result
): Result[] {
  if (isClipboardTextByteLengthOverLimit(query, OPEN_TAB_PALETTE_QUERY_MAX_BYTES)) {
    return []
  }
  const prepared = preparePaletteTabQuery(query)
  if (!prepared) {
    // Too many tokens is a rejected query, not an empty listing.
    return query.trim() ? [] : entries.map((entry) => project(entry, null)).sort(compareUnranked)
  }
  const results: Result[] = []
  for (const entry of entries) {
    const match = matchPaletteTabDocument(entry.document, prepared, {
      isFieldAllowed: options.fieldMode === 'omnibox' ? isOmniboxPaletteTabFieldAllowed : undefined
    })
    if (match) {
      results.push(project(entry, match))
    }
  }
  return results.sort((left, right) => comparePaletteTabResults(left, right, compareUnranked))
}
