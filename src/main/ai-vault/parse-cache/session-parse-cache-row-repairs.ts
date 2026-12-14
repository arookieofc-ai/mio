// Reparse rows cached before a parser fix once, without a schema bump. The pending gate is the
// outer loop, so later opens skip the rows scan.
function rowsRepairSql([versionKey, rowFilter]: [string, string]): string {
  return `
DELETE FROM rows WHERE rowid IN (
  SELECT rows.rowid
  FROM (SELECT 1 WHERE NOT EXISTS (
    SELECT 1 FROM meta WHERE key = '${versionKey}' AND value = '1'
  )) AS pending CROSS JOIN rows
  WHERE ${rowFilter}
);
INSERT OR REPLACE INTO meta(key, value) VALUES ('${versionKey}', '1');
`
}
const ROWS_REPAIR_ENTRIES: readonly [versionKey: string, rowFilter: string][] = [
  ['grok_rows_version', "rows.path GLOB '*[/\\]summary.json'"],
  ['grok_query_unicode_rows_version', "rows.path GLOB '*[/\\]summary.json'"],
  ['pi_title_rows_version', `instr(rows.session, '"agent":"pi"') > 0`],
  ['codebuddy_title_rows_version', "rows.path GLOB '*[/\\].codebuddy[/\\]projects[/\\]*'"],
  [
    'claude_harness_title_rows_version',
    `instr(rows.session, '"agent":"claude"') > 0 AND instr(rows.session, '"title":"<') > 0`
  ],
  ['copilot_usage_rows_version', `instr(rows.session, '"agent":"copilot"') > 0`],
  [
    'opencode_json_parts_rows_version',
    `instr(rows.session, '"agent":"opencode"') > 0 AND rows.path GLOB '*.json'`
  ],
  ['copilot_synthetic_turn_rows_version', `instr(rows.session, '"agent":"copilot"') > 0`],
  [
    'oc_cache_tokens',
    `rows.session GLOB '*"agent":"opencode*' OR rows.session GLOB '*"agent":"zcode*'`
  ],
  [
    'cursor_metadata_title_rows_version',
    `instr(rows.session, '"agent":"cursor"') > 0 AND instr(rows.session, '"title":"<') > 0`
  ],
  ['mio_journal_context_clear_rows_version', "rows.path GLOB '*#mio-journal:*'"],
  [
    'claude_response_usage_rows_version',
    `instr(rows.session, '"agent":"claude"') > 0 OR instr(rows.session, '"agent":"qoder"') > 0`
  ]
]
export const ROWS_REPAIR_SQL = ROWS_REPAIR_ENTRIES.map(rowsRepairSql).join('')
