import type { RenderRow } from './render-row'

export type ProjectRowPermutation = {
  original: readonly RenderRow[]
  originalIndex: Uint32Array
  currentIndex: Uint32Array
  sameGeometry: boolean
  itemPositions?: ReadonlyMap<string, number>
}

const permutations = new WeakMap<readonly RenderRow[], ProjectRowPermutation>()

export function getProjectRowPermutation(rows: readonly RenderRow[]) {
  return permutations.get(rows)
}

export function recordProjectRowPermutation(
  previous: readonly RenderRow[],
  rows: readonly RenderRow[],
  sources: Uint32Array,
  members?: { positions?: ReadonlyMap<string, number>; sameGeometry: boolean }
) {
  const prior = permutations.get(previous)
  const retainSuffix = prior && prior.originalIndex.length > sources.length
  const originalIndex = retainSuffix ? prior.originalIndex.slice() : sources
  const currentIndex = retainSuffix ? prior.currentIndex.slice() : new Uint32Array(sources.length)
  for (let index = 0; index < sources.length; index++) {
    const source = sources[index]
    const original = prior?.originalIndex[source] ?? source
    originalIndex[index] = original
    currentIndex[original] = index
  }
  permutations.set(rows, {
    original: prior?.original ?? previous,
    originalIndex,
    currentIndex,
    sameGeometry: members?.sameGeometry === true && prior?.sameGeometry !== false,
    itemPositions: members?.positions ?? prior?.itemPositions
  })
}

export function indexInProjectOrder<Value>(
  original: ReadonlyMap<string, Value>,
  keys: () => MapIterator<string>,
  get: (key: string) => Value | undefined = (key) => original.get(key)
): ReadonlyMap<string, Value> {
  return {
    size: original.size,
    has: (key) => original.has(key),
    get,
    keys,
    *values(): MapIterator<Value> {
      for (const key of keys()) {
        yield get(key)!
      }
    },
    *entries(): MapIterator<[string, Value]> {
      for (const key of keys()) {
        yield [key, get(key)!]
      }
    },
    [Symbol.iterator]() {
      return this.entries()
    },
    forEach(callback, thisArg) {
      for (const key of keys()) {
        callback.call(thisArg, get(key)!, key, this)
      }
    }
  }
}

export function positionsInProjectOrder(
  order: ProjectRowPermutation,
  original: ReadonlyMap<string, number>,
  keys: string[]
) {
  return indexInProjectOrder(
    original,
    () => keys.values(),
    (key) => {
      const index = original.get(key)
      return index === undefined ? undefined : (order.currentIndex[index] ?? index)
    }
  )
}
