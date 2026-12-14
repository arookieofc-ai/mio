// `mio sheets create|read|write|append|upsert`: cells by tab and A1 range. Values go in the way a
// person typing them would (numbers and dates understood), but text that would start a formula is
// kept as text unless formulas were asked for.
import { z } from 'zod'
import type {
  SheetsReadView,
  SheetsTab,
  SheetsWriteView
} from '../../shared/google/google-files-types'
import { columnLetters, quotedTab, splitA1 } from '../../shared/google/sheets-a1'
import { TOOL_OUTPUT_MAX_CHARS } from '../../shared/tool-output-limits'
import { parseGoogleJson, type GoogleApi } from './google-api-client'
import {
  SHEETS,
  SpreadsheetSchema,
  ValuesSchema,
  asText,
  getSpreadsheet,
  linkOf,
  pickTab,
  valuesUrl,
  written,
  type Spreadsheet
} from './google-sheets-internals'

export type { Cell } from './google-sheets-internals'
export { appendSheet, cellsForInput, upsertSheet, writeSheet } from './google-sheets-writes'

// Room under the output cap for Mio's own lines around the table.
const READ_BUDGET_CHARS = TOOL_OUTPUT_MAX_CHARS - 2_000

const tabsOf = (sheet: Spreadsheet): SheetsTab[] =>
  sheet.sheets.map(({ properties }) => ({
    title: properties.title,
    rows: properties.gridProperties?.rowCount ?? 0,
    columns: properties.gridProperties?.columnCount ?? 0
  }))

export async function createSheet(api: GoogleApi, title: string): Promise<SheetsWriteView> {
  const sheet = await api.send(
    'sheets',
    { method: 'POST', url: SHEETS, json: { properties: { title } } },
    parseGoogleJson(SpreadsheetSchema)
  )
  return written(api, sheet, 'Created', [])
}

export async function readSheet(
  api: GoogleApi,
  args: { ref: string; tab?: string; range?: string }
): Promise<SheetsReadView> {
  const sheet = await getSpreadsheet(api, args.ref)
  const tab = pickTab(sheet, args.tab)
  const answer = await api.get(
    'sheets',
    valuesUrl(
      sheet.spreadsheetId,
      args.range ? `${quotedTab(tab)}!${args.range}` : quotedTab(tab)
    ).toString(),
    parseGoogleJson(ValuesSchema)
  )
  const where = splitA1(answer.range)
  const rows = answer.values.map((row) => row.map(asText))
  // Whole rows only, until the answer's budget; the rest is named as the next range.
  let used = 0
  let kept = 0
  for (const row of rows) {
    used += row.reduce((sum, cell) => sum + cell.length + 3, 8)
    if (used > READ_BUDGET_CHARS && kept > 0) {
      break
    }
    kept++
  }
  const end = /:([A-Za-z]*)(\d*)$/.exec(where.cells)
  const nextRow = where.row + kept
  return {
    account: api.email,
    id: sheet.spreadsheetId,
    title: sheet.properties.title,
    link: linkOf(sheet),
    tabs: tabsOf(sheet),
    range: answer.range,
    values: rows.slice(0, kept),
    origin: { row: where.row, column: where.column },
    ...(kept < rows.length
      ? {
          nextRange: `${columnLetters(where.column)}${nextRow}:${end?.[1] || columnLetters(where.column + rows.reduce((max, row) => Math.max(max, row.length), 0) - 1)}${end?.[2] ?? ''}`
        }
      : {})
  }
}

/** Every tab as a table, for `mio drive read` of a spreadsheet. */
export async function readAllTabs(
  api: GoogleApi,
  ref: string
): Promise<{ title: string; tabs: { title: string; values: string[][]; range: string }[] }> {
  const sheet = await getSpreadsheet(api, ref)
  const url = new URL(`${SHEETS}/${encodeURIComponent(sheet.spreadsheetId)}/values:batchGet`)
  for (const entry of sheet.sheets) {
    url.searchParams.append('ranges', quotedTab(entry.properties.title))
  }
  const answer = await api.get(
    'sheets',
    url.toString(),
    parseGoogleJson(z.object({ valueRanges: z.array(ValuesSchema).default([]) }))
  )
  return {
    title: sheet.properties.title,
    tabs: answer.valueRanges.map((range, index) => ({
      title: sheet.sheets[index]?.properties.title ?? splitA1(range.range).tab ?? '',
      range: range.range,
      values: range.values.map((row) => row.map(asText))
    }))
  }
}
