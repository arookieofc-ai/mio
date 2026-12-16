import {
  composeQuickOpenText,
  QUICK_OPEN_RECENT_QUERY_LIMIT,
  QUICK_OPEN_RESULT_LIMIT,
  rankQuickOpenFiles,
  type QuickOpenIndexedFile
} from '../../../../../shared/quick-open/quick-open-path-search'
import { getQuickOpenPathMasks } from '../../../../../shared/quick-open/quick-open-file-index'
import { quickOpenCharacterMask } from '../../../../../shared/quick-open/quick-open-path-text'
import { QuickOpenRankedResults } from '../../../../../shared/quick-open/quick-open-ranked-results'
import {
  refreshMapEntry,
  setBoundedMapEntry
} from '../../../../../shared/collections/bounded-collection'

export type ExistingFileMatch = {
  kind: 'existing-file'
  matchKind: 'exact-path' | 'exact-basename' | 'literal-basename' | 'fuzzy'
  relativePath: string
}

type FileMatches = {
  prefix: string
  candidates: readonly QuickOpenIndexedFile[]
  recent: Map<string, ExistingFileMatch[]>
}

const matchesByListing = new WeakMap<readonly QuickOpenIndexedFile[], FileMatches>()

function normalizeFileMatchQuery(query: string): string {
  return query.trim().replace(/\\/g, '/')
}

function hasPathSeparator(query: string): boolean {
  return /[\\/]/.test(query)
}

function hasFilenameExtension(query: string): boolean {
  return /(?:^|[\\/])[^\\/]+\.[^\\/]+$/.test(query.trim())
}

// Without path/extension syntax, multi-word queries have settled search precedence over file matches.
export function isUnambiguousSearchQuery(query: string): boolean {
  const trimmed = query.trim()
  return /\s/.test(trimmed) && !hasPathSeparator(trimmed) && !hasFilenameExtension(trimmed)
}

export function isLikelyNewFileIntent(query: string): boolean {
  const trimmed = query.trim()
  if (hasPathSeparator(trimmed)) {
    return true
  }
  if (/\s/.test(trimmed)) {
    return false
  }
  return hasFilenameExtension(trimmed) || /^\.[^.].*$/.test(trimmed)
}

function dedupeMatches(matches: ExistingFileMatch[]): ExistingFileMatch[] {
  const seen = new Set<string>()
  return matches.filter((match) => {
    if (seen.has(match.relativePath)) {
      return false
    }
    seen.add(match.relativePath)
    return true
  })
}

export function findExistingFileMatches(
  query: string,
  indexedFiles: readonly QuickOpenIndexedFile[],
  limit: number
): ExistingFileMatch[] {
  const normalizedQuery = normalizeFileMatchQuery(query)
  if (!normalizedQuery || limit <= 0) {
    return []
  }
  let listing = matchesByListing.get(indexedFiles)
  if (!listing) {
    listing = { prefix: '', candidates: indexedFiles, recent: new Map() }
    matchesByListing.set(indexedFiles, listing)
  }
  const key = `${limit}:${normalizedQuery}`
  let matches = refreshMapEntry(listing.recent, key)
  if (!matches) {
    matches = rankExistingFiles(normalizedQuery, indexedFiles, limit, listing)
    if (limit > QUICK_OPEN_RESULT_LIMIT) {
      return matches
    }
    setBoundedMapEntry(listing.recent, key, matches, QUICK_OPEN_RECENT_QUERY_LIMIT)
  }
  return matches.map((match) => ({ ...match }))
}

function rankExistingFiles(
  normalizedQuery: string,
  indexedFiles: readonly QuickOpenIndexedFile[],
  limit: number,
  listing: FileMatches
): ExistingFileMatch[] {
  const lowerQuery = composeQuickOpenText(normalizedQuery.toLowerCase())
  const files = lowerQuery.startsWith(listing.prefix) ? listing.candidates : indexedFiles
  const candidates: QuickOpenIndexedFile[] = []
  const exactPathMatches: ExistingFileMatch[] = []
  const exactBasenameMatches: ExistingFileMatch[] = []
  const literals =
    !isLikelyNewFileIntent(normalizedQuery) && !/\s/.test(normalizedQuery)
      ? new QuickOpenRankedResults(limit)
      : undefined
  const required =
    files === indexedFiles && listing.prefix && files.length > 500
      ? quickOpenCharacterMask(lowerQuery)
      : 0
  const masks = (required & (required - 1)) !== 0 ? getQuickOpenPathMasks(files) : undefined
  for (let index = 0; index < files.length; index++) {
    if (masks && (masks[index]! & required) !== required) {
      continue
    }
    const file = files[index]!
    if (file.lowerFilename.includes(lowerQuery)) {
      literals?.addDistinctPath(file.path)
    } else if (!file.lowerPath.startsWith(lowerQuery)) {
      continue
    }
    candidates.push(file)
    if (file.lowerPath === lowerQuery) {
      exactPathMatches.push({
        kind: 'existing-file',
        matchKind: 'exact-path',
        relativePath: file.path
      })
    } else if (file.lowerFilename === lowerQuery) {
      exactBasenameMatches.push({
        kind: 'existing-file',
        matchKind: 'exact-basename',
        relativePath: file.path
      })
    }
  }
  listing.prefix = lowerQuery
  listing.candidates = candidates.length === files.length ? files : candidates
  const exactMatches = dedupeMatches([...exactPathMatches, ...exactBasenameMatches])
  if (exactMatches.length >= limit) {
    return exactMatches.slice(0, limit)
  }
  const preferredMatches = literals
    ? dedupeMatches([
        ...exactMatches,
        ...literals.sorted().map(({ path }) => ({
          kind: 'existing-file' as const,
          matchKind: 'literal-basename' as const,
          relativePath: path
        }))
      ])
    : exactMatches
  if (preferredMatches.length >= limit) {
    return preferredMatches.slice(0, limit)
  }
  const fuzzyMatches = rankQuickOpenFiles(normalizedQuery, indexedFiles, limit).map((file) => ({
    kind: 'existing-file' as const,
    matchKind: 'fuzzy' as const,
    relativePath: file.path
  }))

  return dedupeMatches([...preferredMatches, ...fuzzyMatches]).slice(0, limit)
}
