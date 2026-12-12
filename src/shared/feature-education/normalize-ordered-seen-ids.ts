export function normalizeOrderedSeenIds<T>(
  value: unknown,
  isSeenId: (item: unknown) => item is T
): T[] {
  if (!Array.isArray(value)) {
    return []
  }
  const seen = new Set<T>()
  for (const item of value) {
    if (isSeenId(item)) {
      seen.add(item)
    }
  }
  return [...seen]
}
