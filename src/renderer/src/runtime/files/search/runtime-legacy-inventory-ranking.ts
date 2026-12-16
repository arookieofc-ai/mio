import {
  refreshMapEntry,
  setBoundedMapEntry
} from '../../../../../shared/collections/bounded-collection'
import { structuralValuesEqual } from '../../../../../shared/collections/structural-value-equality'
import {
  buildExcludePathPrefixes,
  createQuickOpenExclusionMatcher
} from '../../../../../shared/quick-open/quick-open-filter'
import {
  createQuickOpenInventoryRanker,
  QUICK_OPEN_RECENT_QUERY_LIMIT,
  QUICK_OPEN_REMOTE_QUERY_MAX_CODE_UNITS,
  QUICK_OPEN_RESULT_LIMIT,
  quickOpenRankingKey,
  QuickOpenPathRanker
} from '../../../../../shared/quick-open/quick-open-path-search'
import { lowerQuickOpenPath } from '../../../../../shared/quick-open/quick-open-path-text'
import { legacyInventoryCacheMode, type LegacyInventory } from './runtime-legacy-inventory-budget'

type StreamedInventory = {
  recent: Map<string, SearchResult>
  positions: Uint32Array
  lowerPaths?: readonly (string | null | undefined)[]
  last?: { query: string; count: number }
}
type FilteredInventory = { prefixes: readonly string[] } & ({ paths: string[] } | StreamedInventory)
type InventoryEntries = Iterable<{ retainedBytes: number }>
type SearchResult = { files: string[]; truncated: boolean }
type Search = {
  worktreePath: string | null | undefined
  excludePaths?: string[]
  query: string
  limit: number
}

let rankInventory = createQuickOpenInventoryRanker()
let filteredInventory = new WeakMap<LegacyInventory, FilteredInventory>()

export function clearLegacyInventoryIndex(): void {
  filteredInventory = new WeakMap()
  rankInventory = createQuickOpenInventoryRanker()
}

function prepareStreamedPaths(
  files: LegacyInventory['result']['files'],
  isExcluded: ((path: string) => boolean) | undefined,
  pathBudget: number
) {
  let remaining = pathBudget - files.length * 8
  if (remaining < 0) {
    return undefined
  }
  const lowerPaths: (string | null | undefined)[] = []
  lowerPaths.length = files.length
  for (let index = 0; index < files.length; index++) {
    const { relativePath } = files[index]!
    if (isExcluded?.(relativePath)) {
      lowerPaths[index] = null
      continue
    }
    const lower = lowerQuickOpenPath(relativePath)
    if (lower !== relativePath) {
      remaining -= 64 + lower.length * 2
      if (remaining < 0) {
        break
      }
    }
    lowerPaths[index] = lower === relativePath ? relativePath : lower
  }
  return lowerPaths
}

function rankStreamedInventory(
  { result }: LegacyInventory,
  { query, limit }: Search,
  prefixes: readonly string[],
  cache?: StreamedInventory,
  pathBudget = 0
): SearchResult {
  const ranker = new QuickOpenPathRanker(query, limit)
  const last = cache?.last
  const narrowed = last && ranker.narrows(last.query) ? cache?.positions : undefined
  const length = narrowed && last ? last.count : result.files.length
  const isExcluded =
    !narrowed && prefixes.length ? createQuickOpenExclusionMatcher(prefixes) : undefined
  if (cache && !narrowed && cache.recent.size && !cache.lowerPaths) {
    cache.lowerPaths = prepareStreamedPaths(result.files, isExcluded, pathBudget)
  }
  const lowerPaths = cache?.lowerPaths
  const remember = !/[-_]/.test(query) ? cache : undefined
  if (remember) {
    remember.last = undefined
  }
  let count = 0
  for (let index = 0; index < length; index++) {
    const position = narrowed ? narrowed[index]! : index
    const { relativePath } = result.files[position]!
    const lower = lowerPaths?.[position]
    if (lower === null || (lower === undefined && isExcluded?.(relativePath))) {
      continue
    }
    const matched =
      lower === undefined
        ? ranker.consider(relativePath)
        : ranker.considerPrepared(relativePath, lower)
    if (matched && remember) {
      remember.positions[count++] = position
    }
  }
  if (remember) {
    remember.last = { query, count }
  }
  const matches = ranker.result()
  return { files: matches.paths, truncated: result.truncated || matches.totalCount > limit }
}

export function rankLegacyInventory(
  inventory: LegacyInventory,
  search: Search
): SearchResult | undefined
export function rankLegacyInventory(
  inventory: LegacyInventory,
  search: Search,
  entries: InventoryEntries
): SearchResult
export function rankLegacyInventory(
  inventory: LegacyInventory,
  search: Search,
  entries?: InventoryEntries
): SearchResult | undefined {
  const cached = filteredInventory.get(inventory)
  if (!cached && !entries) {
    return undefined
  }
  const { query, limit } = search
  const { result } = inventory
  const prefixes = buildExcludePathPrefixes(
    search.worktreePath ?? result.rootPath,
    search.excludePaths
  )
  const filtered = cached && structuralValuesEqual(cached.prefixes, prefixes) ? cached : undefined
  if (filtered && 'paths' in filtered) {
    const matches = rankInventory(query, filtered.paths, limit)
    return { files: matches.paths, truncated: result.truncated || matches.totalCount > limit }
  }
  const key =
    Number.isInteger(limit) &&
    limit > 0 &&
    limit <= QUICK_OPEN_RESULT_LIMIT &&
    query.length <= QUICK_OPEN_REMOTE_QUERY_MAX_CODE_UNITS
      ? quickOpenRankingKey(query, limit)
      : undefined
  const hit = filtered && key && refreshMapEntry(filtered.recent, key)
  if (hit) {
    return { files: hit.files.slice(), truncated: hit.truncated }
  }
  if (!entries) {
    return undefined
  }
  const mode = legacyInventoryCacheMode(inventory, prefixes, entries)
  if (mode === 'index') {
    const isExcluded = prefixes.length ? createQuickOpenExclusionMatcher(prefixes) : undefined
    const paths: string[] = []
    for (const { relativePath } of result.files) {
      if (!isExcluded?.(relativePath)) {
        paths.push(relativePath)
      }
    }
    filteredInventory = new WeakMap([[inventory, { prefixes, paths }]])
    const matches = rankInventory(query, paths, limit)
    return { files: matches.paths, truncated: result.truncated || matches.totalCount > limit }
  }
  if (mode === 'none' || !key) {
    return rankStreamedInventory(inventory, search, prefixes)
  }
  const streamed = filtered ?? {
    prefixes,
    recent: new Map<string, SearchResult>(),
    positions: new Uint32Array(result.files.length)
  }
  const matches = rankStreamedInventory(inventory, search, prefixes, streamed, mode.pathBudget)
  setBoundedMapEntry(
    streamed.recent,
    key,
    { ...matches, files: matches.files.slice() },
    QUICK_OPEN_RECENT_QUERY_LIMIT
  )
  if (!filtered) {
    filteredInventory = new WeakMap([[inventory, streamed]])
  }
  return matches
}
