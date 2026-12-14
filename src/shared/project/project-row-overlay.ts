export function overlayProjectRows<T>(
  base: readonly T[],
  overlay: readonly T[],
  keyFor: (entry: T) => string,
  merge?: (previous: T, next: T) => T
): T[] {
  const merged = [...base]
  const indexByKey = new Map(merged.map((entry, index) => [keyFor(entry), index]))
  for (const entry of overlay) {
    const index = indexByKey.get(keyFor(entry))
    if (index === undefined) {
      indexByKey.set(keyFor(entry), merged.length)
      merged.push(entry)
    } else {
      merged[index] = merge ? merge(merged[index]!, entry) : entry
    }
  }
  return merged
}
