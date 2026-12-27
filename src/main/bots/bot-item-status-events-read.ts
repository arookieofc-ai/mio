import type SyncDatabase from '../sqlite/sync-database'

/** Each item's newest status event, by uid. */
export function readStatusEvents(
  db: SyncDatabase,
  uids: readonly string[]
): Record<string, number> {
  return Object.fromEntries(
    db
      .prepare(
        `SELECT named.value AS uid, (SELECT id FROM item_events
           WHERE item_uid = named.value AND kind = 'status' ORDER BY id DESC LIMIT 1) AS id
         FROM json_each(?) AS named`
      )
      .all(JSON.stringify(uids))
      .flatMap((row) => (row.id === null ? [] : [[String(row.uid), Number(row.id)]]))
  )
}
