import { structuralValuesEqual } from '../../../../shared/collections/structural-value-equality'

const ASSIGN_CATALOG_LIMIT = 1021
const MIN_INDEXED_INSERTION_SIZE = 128
const replacementKeys = new WeakMap<object, readonly (string | symbol)[] | null>()
const insertionKeys = new WeakMap<object, (string | symbol)[]>()

function copyCatalogByKeys<Value>(
  current: Record<string | symbol, Value>,
  keys: readonly (string | symbol)[],
  addition?: { key: string; value: Value }
): Record<string, Value> {
  const copy: Record<string | symbol, Value> = Object.create(null)
  for (const key of keys) {
    copy[key] = current[key]
  }
  if (addition) {
    copy[addition.key] = addition.value
  }
  Object.setPrototypeOf(copy, Object.prototype)
  return copy
}

export function copyCatalogForReplacement<Value>(
  current: Record<string | symbol, Value>
): Record<string, Value> {
  let keys = replacementKeys.get(current)
  let copy: Record<string | symbol, Value>
  if (keys === undefined) {
    copy = { ...current }
    const ownKeys = Reflect.ownKeys(copy)
    keys = ownKeys.length < ASSIGN_CATALOG_LIMIT ? null : ownKeys
  } else if (keys === null) {
    copy = Object.hasOwn(current, '__proto__') ? { ...current } : Object.assign({}, current)
  } else {
    copy = copyCatalogByKeys(current, keys)
  }
  replacementKeys.set(copy, keys)
  return copy
}

export function withCatalogEntry<Value>(
  current: Record<string, Value>,
  key: string,
  value: Value
): Record<string, Value> {
  if (!Object.prototype.propertyIsEnumerable.call(current, key)) {
    const keys = insertionKeys.get(current)
    const next =
      keys && keys.length >= MIN_INDEXED_INSERTION_SIZE
        ? copyCatalogByKeys(current, keys, { key, value })
        : { ...current, [key]: value }
    if (keys) {
      insertionKeys.delete(current)
      keys.push(key)
      insertionKeys.set(next, keys)
    } else {
      insertionKeys.set(next, Reflect.ownKeys(next))
    }
    return next
  }
  if (key === '__proto__') {
    return { ...current, [key]: value }
  }
  const next = copyCatalogForReplacement(current)
  next[key] = value
  return next
}

/**
 * Reuses equal record values from `previous` — and the whole map when nothing
 * changed — so a cloned no-op refresh leaves Object.is subscribers untouched.
 */
export function reuseEqualRecordMap<T>(
  previous: Readonly<Record<string, T>>,
  next: Readonly<Record<string, T>>
): Readonly<Record<string, T>> {
  const nextKeys = Object.keys(next)
  // Equal count plus every next key’s equal previous value proves key-set equality; removals cause count or lookup misses.
  let identical = nextKeys.length === Object.keys(previous).length
  const reconciled: Record<string, T> = {}
  for (const key of nextKeys) {
    const existing = Object.hasOwn(previous, key) ? previous[key] : undefined
    if (existing !== undefined && structuralValuesEqual(existing, next[key])) {
      reconciled[key] = existing
      continue
    }
    identical = false
    reconciled[key] = next[key]
  }
  return identical ? previous : reconciled
}
