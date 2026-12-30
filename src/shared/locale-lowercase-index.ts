export type LocaleLowercaseIndex = {
  text: string
  originalStartByNormalizedOffset: number[] | null
  originalEndByNormalizedOffset: number[] | null
}

export function buildContextualLocaleLowercaseIndex(original: string): LocaleLowercaseIndex {
  const text = original.toLocaleLowerCase()
  if (text.length === original.length) {
    return { text, originalStartByNormalizedOffset: null, originalEndByNormalizedOffset: null }
  }

  const starts: number[] = []
  const ends: number[] = []
  let offset = 0
  // Contextual length changes stay within a base and its marks; final sigma changes only shape.
  for (const [run] of original.matchAll(/[\s\S]\p{M}*/gu)) {
    const characters = Array.from(run)
    const lengths = characters.map((character) => character.toLocaleLowerCase().length)
    let difference =
      run.toLocaleLowerCase().length - lengths.reduce((sum, length) => sum + length, 0)
    // Lithuanian can insert a dot after the base; Turkish/Azeri can remove its following dot.
    if (difference > 0) {
      lengths[0] += difference
    }
    for (const [index, character] of characters.entries()) {
      let length = lengths[index]
      if (difference < 0 && character === '\u0307') {
        length += difference
        difference = 0
      }
      const end = offset + character.length
      for (let unit = 0; unit < length; unit++) {
        starts.push(offset)
        ends.push(end)
      }
      offset = end
    }
  }
  return { text, originalStartByNormalizedOffset: starts, originalEndByNormalizedOffset: ends }
}

export function buildLocaleLowercaseIndex(text: string, query?: string): LocaleLowercaseIndex {
  // A well-formed query cannot match only half a surrogate pair.
  const needsPairOffsets =
    /[\ud800-\udbff][\udc00-\udfff]/.test(text) && (query === undefined || /\p{Cs}/u.test(query))
  if (!needsPairOffsets && !text.includes('\u0307')) {
    // Preserve per-character sigma casing even at word endings.
    const source = text.includes('Σ') ? text.replaceAll('Σ', 'σ') : text
    const folded = source.toLocaleLowerCase()
    if (folded.length === text.length) {
      return {
        text: folded,
        originalStartByNormalizedOffset: null,
        originalEndByNormalizedOffset: null
      }
    }
  }

  let normalized = ''
  let starts: number[] | null = null
  let ends: number[] | null = null
  let originalOffset = 0

  for (const char of text) {
    const normalizedChar = char.toLocaleLowerCase()
    const originalEnd = originalOffset + char.length
    if (!starts && (char.length !== 1 || normalizedChar.length !== 1)) {
      starts = Array.from({ length: originalOffset }, (_, index) => index)
      ends = Array.from({ length: originalOffset }, (_, index) => index + 1)
    }
    // Locale folding can expand UTF-16 (İ → i + combining dot); map normalized matches back to original DOM offsets.
    for (let i = 0; i < normalizedChar.length; i += 1) {
      starts?.push(originalOffset)
      ends?.push(originalEnd)
    }
    normalized += normalizedChar
    originalOffset = originalEnd
  }

  return {
    text: normalized,
    originalStartByNormalizedOffset: starts,
    originalEndByNormalizedOffset: ends
  }
}
