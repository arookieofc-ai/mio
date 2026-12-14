import { structuralValuesEqual } from '../../../../../shared/collections/structural-value-equality'
import {
  buildExcludePathPrefixes,
  createQuickOpenExclusionMatcher
} from '../../../../../shared/quick-open/quick-open-filter'
import {
  createQuickOpenInventoryRanker,
  QuickOpenPathRanker
} from '../../../../../shared/quick-open/quick-open-path-search'
import { canIndexLegacyInventory, type LegacyInventory } from './runtime-legacy-inventory-budget'

type FilteredInventory = { prefixes: readonly string[]; paths: string[] }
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
  let matches
  if (cached && structuralValuesEqual(cached.prefixes, prefixes)) {
    matches = rankInventory(query, cached.paths, limit)
  } else if (!entries) {
    return undefined
  } else {
    const ranker = canIndexLegacyInventory(inventory, prefixes, entries)
      ? undefined
      : new QuickOpenPathRanker(query, limit)
    const paths: string[] = []
    const isExcluded = prefixes.length ? createQuickOpenExclusionMatcher(prefixes) : undefined
    for (const { relativePath } of result.files) {
      if (isExcluded?.(relativePath)) {
        continue
      }
      if (ranker) {
        ranker.consider(relativePath)
      } else {
        paths.push(relativePath)
      }
    }
    if (ranker) {
      matches = ranker.result()
    } else {
      filteredInventory = new WeakMap([[inventory, { prefixes, paths }]])
      matches = rankInventory(query, paths, limit)
    }
  }
  return { files: matches.paths, truncated: result.truncated || matches.totalCount > limit }
}
