/** Rows that are not part of the conversation but happened during it, such as a worker's approval:
 *  the message each follows is the last dated one at or before its time; null when no message is
 *  dated. A row older than every loaded message waits for the history it belongs to. */
export function anchorNativeChatTimedRows(
  dated: readonly { id: string; at: number }[],
  rows: readonly { key: string; at: number }[]
): [key: string, messageId: string | null][] {
  const ordered = rows.toSorted((left, right) => left.at - right.at)
  if (!dated.length) {
    return ordered.map(({ key }) => [key, null])
  }
  const anchors: [string, string][] = []
  let position = dated.length - 1
  let cutoff = Infinity
  for (let index = ordered.length - 1; index >= 0; index -= 1) {
    const row = ordered[index]!
    if (Number.isNaN(row.at)) {
      continue
    }
    if (row.at > cutoff) {
      position = dated.length - 1
    }
    cutoff = row.at
    while (position >= 0) {
      const message = dated[position]!
      if (message.at <= cutoff) {
        anchors.push([row.key, message.id])
        break
      }
      position -= 1
    }
  }
  return anchors.toReversed()
}
