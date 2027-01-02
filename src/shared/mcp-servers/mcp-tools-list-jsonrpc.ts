import { isPlainSchemaObject } from './mcp-array-items-schema'

export function toolsListRequestIds(payload: unknown): Set<string | number> {
  const ids = new Set<string | number>()
  for (const entry of Array.isArray(payload) ? payload : [payload]) {
    if (
      isPlainSchemaObject(entry) &&
      entry.method === 'tools/list' &&
      Object.hasOwn(entry, 'id') &&
      (typeof entry.id === 'string' || typeof entry.id === 'number')
    ) {
      ids.add(entry.id)
    }
  }
  return ids
}
