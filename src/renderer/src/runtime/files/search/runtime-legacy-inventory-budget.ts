import type {
  RuntimeFileListEntry,
  RuntimeFileListResult
} from '../../../../../shared/file-listing/runtime-file-list'
import {
  FILE_INVENTORY_MAX_BYTES,
  FILE_INVENTORY_MAX_PATH_BYTES,
  FileInventoryCapacityError
} from '../../../../../shared/file-listing/file-inventory-budget'
import { isUtf8ByteLengthWithinLimit } from '../../../../../shared/text/utf8-byte-limits'
import { QUICK_OPEN_LISTING_MAX_RESULTS } from '../../../../../shared/quick-open/quick-open-listing-limits'
import {
  QUICK_OPEN_RECENT_QUERY_LIMIT,
  QUICK_OPEN_REMOTE_QUERY_MAX_CODE_UNITS,
  QUICK_OPEN_RESULT_LIMIT
} from '../../../../../shared/quick-open/quick-open-path-search'

export type LegacyInventory = { result: RuntimeFileListResult; retainedBytes: number }
export const LEGACY_INVENTORY_CACHE_LIMIT = 8
const INDEX_BUDGET_BYTES = FILE_INVENTORY_MAX_BYTES / LEGACY_INVENTORY_CACHE_LIMIT
const RECENT_RESULTS_BYTES =
  QUICK_OPEN_RECENT_QUERY_LIMIT *
  (128 + 2 * QUICK_OPEN_REMOTE_QUERY_MAX_CODE_UNITS + 8 * QUICK_OPEN_RESULT_LIMIT)
export const MAX_INVENTORY_BYTES_WITH_INDEX = FILE_INVENTORY_MAX_BYTES - INDEX_BUDGET_BYTES

export function legacyInventoryCacheMode(
  inventory: LegacyInventory,
  prefixes: readonly string[],
  entries: Iterable<{ retainedBytes: number }>
): 'index' | 'none' | { pathBudget: number } {
  let prefixBytes = 0
  for (const prefix of prefixes) {
    prefixBytes += 64 + prefix.length * 2
  }
  let bytes = 0
  for (const entry of entries) {
    bytes += entry.retainedBytes
  }
  if (bytes > MAX_INVENTORY_BYTES_WITH_INDEX) {
    return 'none'
  }
  if (
    inventory.result.files.length <= QUICK_OPEN_LISTING_MAX_RESULTS &&
    inventory.retainedBytes + prefixBytes <= INDEX_BUDGET_BYTES
  ) {
    return 'index'
  }
  const positionBytes = inventory.result.files.length * Uint32Array.BYTES_PER_ELEMENT
  const pathBudget = INDEX_BUDGET_BYTES - prefixBytes - positionBytes - RECENT_RESULTS_BYTES
  return pathBudget >= 0 ? { pathBudget } : 'none'
}

export function decodeLegacyQuickOpenInventory(
  value: unknown,
  maxBytes = FILE_INVENTORY_MAX_BYTES
): LegacyInventory {
  if (
    typeof value !== 'object' ||
    value === null ||
    !('files' in value) ||
    !Array.isArray(value.files) ||
    !('worktree' in value) ||
    typeof value.worktree !== 'string' ||
    !('rootPath' in value) ||
    typeof value.rootPath !== 'string' ||
    !('totalCount' in value) ||
    typeof value.totalCount !== 'number' ||
    !Number.isSafeInteger(value.totalCount) ||
    value.totalCount < value.files.length ||
    !('truncated' in value) ||
    typeof value.truncated !== 'boolean'
  ) {
    throw new Error('Invalid remote file inventory')
  }
  let retainedBytes = 128 + (value.worktree.length + value.rootPath.length) * 2
  const files: RuntimeFileListEntry[] = []
  for (const file of value.files) {
    if (
      typeof file !== 'object' ||
      file === null ||
      !('relativePath' in file) ||
      typeof file.relativePath !== 'string' ||
      !('basename' in file) ||
      typeof file.basename !== 'string' ||
      !('kind' in file) ||
      (file.kind !== 'text' && file.kind !== 'binary')
    ) {
      throw new Error('Invalid remote file inventory entry')
    }
    retainedBytes += 128 + (file.relativePath.length + file.basename.length) * 2
    if (
      retainedBytes > maxBytes ||
      !isUtf8ByteLengthWithinLimit(file.relativePath, FILE_INVENTORY_MAX_PATH_BYTES) ||
      !isUtf8ByteLengthWithinLimit(file.basename, FILE_INVENTORY_MAX_PATH_BYTES)
    ) {
      throw new FileInventoryCapacityError()
    }
    files.push({ relativePath: file.relativePath, basename: file.basename, kind: file.kind })
  }
  if (retainedBytes > maxBytes) {
    throw new FileInventoryCapacityError()
  }
  return {
    result: {
      worktree: value.worktree,
      rootPath: value.rootPath,
      files,
      totalCount: value.totalCount,
      truncated: value.truncated,
      ...('quickOpenSearchVersion' in value && typeof value.quickOpenSearchVersion === 'number'
        ? { quickOpenSearchVersion: value.quickOpenSearchVersion }
        : {})
    },
    retainedBytes
  }
}

export function pruneLegacyInventoryCache<T extends { retainedBytes: number }>(
  cache: Map<string, T>,
  maxEntries: number,
  maxBytes = FILE_INVENTORY_MAX_BYTES
): number {
  let bytes = Array.from(cache.values()).reduce((sum, entry) => sum + entry.retainedBytes, 0)
  while (cache.size > maxEntries || bytes > maxBytes) {
    const oldest = cache.entries().next().value
    if (!oldest) {
      break
    }
    bytes -= oldest[1].retainedBytes
    cache.delete(oldest[0])
  }
  return bytes
}
