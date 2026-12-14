// Not `Map.groupBy`: the relay's Node 18 and older phone WebViews (Chrome < 117) lack it.
export function groupedBy<T, K>(items: readonly T[], keyOf: (item: T) => K): Map<K, T[]> {
  const groups = new Map<K, T[]>()
  for (const item of items) {
    appendToGroup(groups, keyOf(item), item)
  }
  return groups
}

export function appendToGroup<Item, Key>(groups: Map<Key, Item[]>, key: Key, item: Item): void {
  const group = groups.get(key)
  if (group) {
    group.push(item)
  } else {
    groups.set(key, [item])
  }
}
