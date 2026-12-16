import {
  scoreQuickOpenTerm,
  scoreQuickOpenTerms,
  type QuickOpenIndexedFile
} from './quick-open-path-score'
import {
  createQuickOpenTermProgress,
  hasStableQuickOpenOffsets,
  lowerQuickOpenPath,
  quickOpenCharacterMask,
  quickOpenFilename,
  type QuickOpenQueryTerm,
  WORD_START_BONUS
} from './quick-open-path-text'
import { QuickOpenRankedResults } from './quick-open-ranked-results'

export const QUICK_OPEN_LARGE_LISTING_SIZE = 512
export type QuickOpenListing = readonly QuickOpenIndexedFile[]
export type QuickOpenRanking = {
  results: ReturnType<QuickOpenRankedResults['sorted']>
  totalCount?: number
}

export type QuickOpenListingProgress = {
  text: string
  fixed: string | undefined
  cursor: ReturnType<typeof createQuickOpenTermProgress>
}

export function prepareQuickOpenProgress(
  terms: readonly QuickOpenQueryTerm[],
  previous: {
    terms: readonly QuickOpenQueryTerm[]
    matches: QuickOpenListing
    progress?: QuickOpenListingProgress
  }
): QuickOpenListingProgress | undefined {
  const first = terms[0]
  if (
    !first ||
    terms.length > 2 ||
    first.withoutSeparators !== undefined ||
    terms[1]?.withoutSeparators !== undefined
  ) {
    return undefined
  }
  let text = first.text
  let fixed: string | undefined
  if (terms[1]) {
    const unchanged = terms.find((term) => previous.terms.some((prior) => prior.text === term.text))
    if (!unchanged) {
      return undefined
    }
    fixed = unchanged.text
    text = unchanged === first ? terms[1].text : first.text
  }
  const prior = previous.progress
  const cursor =
    prior && prior.fixed === fixed && text.startsWith(prior.text)
      ? prior.cursor
      : createQuickOpenTermProgress(previous.matches.length)
  return { text, fixed, cursor }
}

type ListingEdit = {
  previous: WeakRef<QuickOpenListing>
  start: number
  end: number
}
const edits = new WeakMap<QuickOpenListing, ListingEdit>()
const stableListings = new WeakSet<QuickOpenListing>()
const pathMasks = new WeakMap<QuickOpenListing, Int32Array>()

function sharedPathPrefix(first: string, last: string): string {
  const limit = Math.min(first.length, last.length)
  let end = 0
  while (end < limit && first.charCodeAt(end) === last.charCodeAt(end)) {
    end++
  }
  return first.slice(0, end)
}

function fillQuickOpenPathMasks(files: readonly { lowerPath: string }[], masks: Int32Array): void {
  let index = 0
  while (index < files.length) {
    const end = Math.min(index + 64, files.length)
    const prefix = sharedPathPrefix(files[index]!.lowerPath, files[end - 1]!.lowerPath)
    if (prefix.length >= 16) {
      const mask = quickOpenCharacterMask(prefix)
      while (index < files.length && files[index]!.lowerPath.indexOf(prefix) === 0) {
        masks[index] = mask | quickOpenCharacterMask(files[index]!.lowerPath, prefix.length)
        index++
      }
    }
    for (; index < end; index++) {
      masks[index] = quickOpenCharacterMask(files[index]!.lowerPath)
    }
  }
}

export function getQuickOpenPathMasks(files: QuickOpenListing): Int32Array {
  const cached = pathMasks.get(files)
  if (cached) {
    return cached
  }
  const masks = new Int32Array(files.length)
  const edit = edits.get(files)
  const previous = edit?.previous.deref()
  const prior = previous && pathMasks.get(previous)
  if (edit && prior) {
    const end = edit.end + files.length - prior.length
    masks.set(prior.subarray(0, edit.start))
    masks.set(prior.subarray(edit.end), end)
    for (let index = edit.start; index < end; index++) {
      masks[index] = quickOpenCharacterMask(files[index]!.lowerPath)
    }
  } else {
    fillQuickOpenPathMasks(files, masks)
  }
  pathMasks.set(files, masks)
  return masks
}

export function prepareQuickOpenFiles(files: readonly string[]): QuickOpenIndexedFile[] {
  return prepareQuickOpenRows(files)
}

function prepareQuickOpenRows(files: readonly string[], previous?: QuickOpenListing) {
  const directory = { prefix: '', lowerPrefix: '', needsComposition: false }
  const stable = previous && stableListings.has(previous)
  const shift = previous ? files.length - previous.length : 0

  function prepare(path: string, inputIndex: number) {
    const lowerPath = lowerQuickOpenPath(path, undefined, directory)
    return { path, lowerPath, lowerFilename: quickOpenFilename(lowerPath), inputIndex }
  }

  function refresh(path: string, inputIndex: number) {
    const prior = previous?.[inputIndex]
    if (prior?.path === path && (stable || hasStableQuickOpenOffsets(path))) {
      return prior
    }
    if (shift && previous && inputIndex >= shift) {
      const shifted = previous[inputIndex - shift]
      if (shifted?.path === path && (stable || hasStableQuickOpenOffsets(path))) {
        return {
          path,
          lowerPath: shifted.lowerPath,
          lowerFilename: shifted.lowerFilename,
          inputIndex
        }
      }
    }
    return prepare(path, inputIndex)
  }

  const rows = files.map(previous ? refresh : prepare)
  if (!directory.needsComposition && rows.length >= QUICK_OPEN_LARGE_LISTING_SIZE) {
    stableListings.add(rows)
  }
  return rows
}

function refreshQuickOpenFiles(
  paths: readonly string[],
  last: WeakRef<QuickOpenListing>,
  maxEdit: number
): QuickOpenListing {
  const previous = last.deref()
  if (!previous || (previous.at(-1)?.path !== paths.at(-1) && previous[0]?.path !== paths[0])) {
    return prepareQuickOpenFiles(paths)
  }
  const shift = paths.length - previous.length
  let start = 0
  const sharedLength = Math.min(previous.length, paths.length)
  while (start < sharedLength && previous[start]!.path === paths[start]) {
    start++
  }
  if (!shift && start === paths.length) {
    return previous
  }
  const files = prepareQuickOpenRows(paths, previous)
  if (Math.abs(shift) > maxEdit) {
    return files
  }
  let end = previous.length
  while (end > start && end + shift > start) {
    const prior = previous[end - 1]!
    const next = files[end + shift - 1]!
    if (prior.path !== next.path || prior.lowerPath !== next.lowerPath) {
      break
    }
    end--
  }
  if (end - start + Math.max(0, shift) <= maxEdit) {
    edits.set(files, { previous: last, start, end })
  }
  return files
}

export function createQuickOpenFileCache(retention: 'per-listing' | 'latest', maxEdit: number) {
  let prepared = new WeakMap<readonly string[], QuickOpenListing>()
  let last: WeakRef<QuickOpenListing> | undefined
  return (paths: readonly string[]): QuickOpenListing => {
    const cached = prepared.get(paths)
    if (cached) {
      return cached
    }
    const reusable = paths.length >= QUICK_OPEN_LARGE_LISTING_SIZE && typeof WeakRef === 'function'
    const listing =
      reusable && last ? refreshQuickOpenFiles(paths, last, maxEdit) : prepareQuickOpenFiles(paths)
    if (retention === 'latest') {
      prepared = new WeakMap()
    }
    prepared.set(paths, listing)
    if (reusable && listing !== last?.deref()) {
      last = new WeakRef(listing)
    }
    return listing
  }
}

export function rankQuickOpenListingEdit(
  files: QuickOpenListing,
  terms: readonly QuickOpenQueryTerm[],
  limit: number,
  lookup: (previous: QuickOpenListing) => QuickOpenRanking | undefined
): QuickOpenRanking | undefined {
  const edit = edits.get(files)
  const previous = edit?.previous.deref()
  if (!edit || !previous || !Number.isInteger(limit)) {
    return undefined
  }
  const cached = lookup(previous)
  if (!cached) {
    return undefined
  }
  const { start, end } = edit
  const shift = files.length - previous.length
  const results = new QuickOpenRankedResults(limit)
  for (const { path, score, inputIndex } of cached.results) {
    if (inputIndex >= start && inputIndex < end) {
      return undefined
    }
    results.add(path, score, inputIndex >= end ? inputIndex + shift : inputIndex)
  }
  let totalCount = cached.totalCount
  if (totalCount !== undefined) {
    for (let index = start; index < end; index++) {
      totalCount -= Number(scoreQuickOpenTerms(terms, previous[index]!) !== null)
    }
  }
  for (let index = start; index < end + shift; index++) {
    const file = files[index]!
    const score = scoreQuickOpenTerms(terms, file)
    if (score !== null) {
      results.add(file.path, score, index)
      if (totalCount !== undefined) {
        totalCount++
      }
    }
  }
  return { results: results.sorted(), totalCount }
}

export function rankMatchingFilenames(
  { text, withoutSeparators }: QuickOpenQueryTerm,
  files: readonly QuickOpenIndexedFile[],
  limit: number,
  masks: Int32Array | undefined,
  required: number
) {
  if (
    withoutSeparators !== undefined ||
    text.length < (masks ? 3 : 2) ||
    text.includes('/') ||
    files.length <= limit * 8
  ) {
    return undefined
  }
  const matches: QuickOpenIndexedFile[] | undefined = masks ? undefined : []
  const winners = new QuickOpenRankedResults(limit)
  for (let index = 0; index < files.length; index++) {
    if (masks && (masks[index]! & required) !== required) {
      continue
    }
    const file = files[index]!
    if (file.lowerFilename.includes(text)) {
      matches?.push(file)
      const score = scoreQuickOpenTerm(text, file)
      if (score !== null) {
        winners.add(file.path, score, file.inputIndex)
      }
    }
  }
  const bestScoreOutsideFilename = -WORD_START_BONUS * text.length
  if (!winners.filledBelow(bestScoreOutsideFilename)) {
    return undefined
  }
  return {
    results: winners.sorted(),
    filenames: matches && { prefix: text, matches }
  }
}
