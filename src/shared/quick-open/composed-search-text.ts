export const NON_ASCII = /[\u0080-\u{10ffff}]/u

// Why: macOS often stores names decomposed (NFD) while keyboards type composed (NFC); recompose after
// lowercasing too, since case mapping can leave a sequence decomposed (J\u030c → j\u030c, not ǰ).
export function composeQuickOpenText(text: string): string {
  return NON_ASCII.test(text) ? text.normalize('NFC') : text
}

// Why: toLowerCase picks ς or σ by position in the word; fold both to σ so the two sides agree.
function foldCase(text: string): string {
  return text.toLowerCase().replaceAll('\u03c2', '\u03c3')
}

export function lowerComposedSearchText(text: string): string {
  return composeQuickOpenText(foldCase(text))
}

export type ComposedSearchQuery = { lower: string; composed: string | null }

// Compose after lowercasing; NFC first can leave J + U+030C split. ASCII
// queries skip the composed fallback, which only helps non-ASCII queries.
export function toComposedSearchQuery(query: string): ComposedSearchQuery {
  const lower = foldCase(query)
  return { lower, composed: NON_ASCII.test(lower) ? lower.normalize('NFC') : null }
}

/** The distinct words of a search, folded; empty for a blank search. */
export function toSearchWords(query: string): ComposedSearchQuery[] {
  return [...new Set(foldCase(query).split(/\s+/))].filter(Boolean).map(toComposedSearchQuery)
}

// Plain match first keeps hits like "cafe" in a decomposed "Café"; the composed
// fallback lets typed text find names macOS stored decomposed (NFD).
export function matchComposedSearchText<T>(
  lowerText: string,
  query: ComposedSearchQuery,
  match: (text: string, query: string) => T | null
): T | null {
  const plain = match(lowerText, query.lower)
  if (plain !== null || query.composed === null) {
    return plain
  }
  const composedText = lowerComposedSearchText(lowerText)
  // Already composed and folded on both sides: the retry would repeat the plain miss.
  return composedText === lowerText && query.composed === query.lower
    ? null
    : match(composedText, query.composed)
}

const includesOrNull = (text: string, query: string): true | null =>
  text.includes(query) ? true : null

export function includesComposedSearchText(lowerText: string, query: ComposedSearchQuery): boolean {
  return matchComposedSearchText(lowerText, query, includesOrNull) !== null
}

export function matchesSearchWords(text: string, words: readonly ComposedSearchQuery[]): boolean {
  return words.every((word) => includesComposedSearchText(text, word))
}
