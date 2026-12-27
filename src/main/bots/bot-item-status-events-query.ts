export const BOT_ITEM_STATUS_EVENTS_QUERY = `SELECT named.value AS uid, (SELECT id FROM item_events
  WHERE item_uid = named.value AND kind = 'status' ORDER BY id DESC LIMIT 1) AS id
FROM json_each(?) AS named`
