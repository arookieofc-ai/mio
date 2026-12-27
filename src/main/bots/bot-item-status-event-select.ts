import type { SqliteRow } from '../sqlite/sqlite-statement'

export const botItemStatusEventSelect =
  "(SELECT id FROM item_events WHERE item_uid = items.uid AND kind = 'status' ORDER BY id DESC LIMIT 1) AS status_event_id"

export function botItemStatusEvents(rows: readonly SqliteRow[]): Record<string, number> {
  return Object.fromEntries(
    rows.flatMap((row) =>
      row.status_event_id === null ? [] : [[String(row.uid), Number(row.status_event_id)]]
    )
  )
}
