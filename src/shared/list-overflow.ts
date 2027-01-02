/** A list cut to `limit` (rows `keep` picks stay past it), and how many rows its "Show N more"
 *  stands for: never 1, since that row shows instead. */
export function visibleWithOverflow<T>(
  items: readonly T[],
  limit: number,
  keep?: (item: T) => boolean
): { visible: T[]; hiddenCount: number } {
  const visible = keep
    ? items.filter((item, index) => index < limit || keep(item))
    : items.slice(0, Math.max(0, limit))
  return visible.length === items.length - 1
    ? { visible: [...items], hiddenCount: 0 }
    : { visible, hiddenCount: items.length - visible.length }
}
