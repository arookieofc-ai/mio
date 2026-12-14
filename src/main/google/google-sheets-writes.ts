// Write operations for `mio sheets write|append|upsert`: update ranges, append rows, upsert by key.
import { z } from 'zod'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import type { SheetsWriteView } from '../../shared/google/google-files-types'
import { columnLetters, columnNumber, splitA1, quotedTab } from '../../shared/google/sheets-a1'
import { GoogleToolError, parseGoogleJson, type GoogleApi } from './google-api-client'
import {
  SHEETS,
  ValuesSchema,
  asText,
  getSpreadsheet,
  pickTab,
  valuesUrl,
  written,
  type Cell,
  type Spreadsheet
} from './google-sheets-internals'

type ValuesWrite = { ref: string; tab?: string; values: Cell[][]; formulas?: boolean }

const UpdateSchema = lazyZodSchema(() => z.object({ updatedRange: z.string().optional() }))

export async function writeSheet(
  api: GoogleApi,
  args: ValuesWrite & { range: string }
): Promise<SheetsWriteView> {
  const sheet = await getSpreadsheet(api, args.ref)
  const range = `${quotedTab(pickTab(sheet, args.tab))}!${args.range}`
  const url = valuesUrl(sheet.spreadsheetId, range)
  url.searchParams.set('valueInputOption', 'USER_ENTERED')
  const values = cellsForInput(args.values, args.formulas === true)
  const answer = await api.send(
    'sheets',
    { method: 'PUT', url: url.toString(), json: { range, majorDimension: 'ROWS', values } },
    parseGoogleJson(UpdateSchema)
  )
  return written(api, sheet, `Wrote ${values.length} row${values.length === 1 ? '' : 's'}`, [
    answer.updatedRange ?? range
  ])
}

async function appendRows(api: GoogleApi, sheet: Spreadsheet, tab: string, values: Cell[][]) {
  const url = valuesUrl(sheet.spreadsheetId, `${quotedTab(tab)}!A1`, ':append')
  url.searchParams.set('valueInputOption', 'USER_ENTERED')
  url.searchParams.set('insertDataOption', 'INSERT_ROWS')
  const answer = await api.send(
    'sheets',
    { method: 'POST', url: url.toString(), json: { majorDimension: 'ROWS', values } },
    parseGoogleJson(z.object({ updates: UpdateSchema.optional() }))
  )
  return answer.updates?.updatedRange ?? quotedTab(tab)
}

export async function appendSheet(api: GoogleApi, args: ValuesWrite): Promise<SheetsWriteView> {
  const sheet = await getSpreadsheet(api, args.ref)
  const values = cellsForInput(args.values, args.formulas === true)
  const range = await appendRows(api, sheet, pickTab(sheet, args.tab), values)
  return written(api, sheet, `Added ${values.length} row${values.length === 1 ? '' : 's'}`, [range])
}

/** Updates the row whose key column matches, else adds it. Not atomic: a concurrent edit can race. */
export async function upsertSheet(
  api: GoogleApi,
  args: ValuesWrite & { key: string }
): Promise<SheetsWriteView> {
  const sheet = await getSpreadsheet(api, args.ref)
  const tab = pickTab(sheet, args.tab)
  const current = await api.get(
    'sheets',
    valuesUrl(sheet.spreadsheetId, quotedTab(tab)).toString(),
    parseGoogleJson(ValuesSchema)
  )
  const origin = splitA1(current.range)
  const existing = current.values.map((row) => row.map((cell) => asText(cell).trim()))
  const header = existing[0] ?? []
  const keyIndex = keyColumn(header, args.key, origin.column)
  // Keys match the stored text; the formula escape applies only to what gets written.
  const formulas = args.formulas === true
  // A header row passed along with the data is not a row to add.
  const rows = args.values.filter((row, index) => !(index === 0 && sameRow(row, header)))
  const keys = rows.map((row) => asText(row[keyIndex]).trim())
  requireUniqueUpsertKeys(keys, args.key)
  const updates: { range: string; values: Cell[][] }[] = []
  const additions: Cell[][] = []
  for (const [rowIndex, row] of rows.entries()) {
    const key = keys[rowIndex]
    const at = existing.findIndex((line, index) => index > 0 && line[keyIndex] === key)
    if (at === -1) {
      additions.push(row)
      continue
    }
    updates.push({
      range: `${quotedTab(tab)}!${columnLetters(origin.column)}${origin.row + at}`,
      values: cellsForInput([row], formulas)
    })
  }
  const ranges: string[] = []
  if (updates.length > 0) {
    await api.send(
      'sheets',
      {
        method: 'POST',
        url: `${SHEETS}/${encodeURIComponent(sheet.spreadsheetId)}/values:batchUpdate`,
        json: { valueInputOption: 'USER_ENTERED', data: updates }
      },
      parseGoogleJson(z.object({}).passthrough())
    )
    ranges.push(...updates.map((update) => update.range))
  }
  if (additions.length > 0) {
    ranges.push(await appendRows(api, sheet, tab, cellsForInput(additions, formulas)))
  }
  return written(api, sheet, `Updated ${updates.length}, added ${additions.length}`, ranges)
}

function requireUniqueUpsertKeys(keys: readonly string[], column: string): void {
  const seen = new Set<string>()
  for (const key of keys) {
    if (!key) {
      throw new GoogleToolError(`A row has no value in the key column ${column}.`)
    }
    if (seen.has(key)) {
      throw new GoogleToolError(
        `Duplicate input key ${JSON.stringify(key)}. Keep one input row per key; nothing changed.`
      )
    }
    seen.add(key)
  }
}

/** The key column by its header (ignoring case), or by letter when no header has that name. */
function keyColumn(header: string[], key: string, firstColumn: number): number {
  const byName = header.findIndex((name) => name.toLowerCase() === key.trim().toLowerCase())
  if (byName !== -1) {
    return byName
  }
  if (/^[A-Za-z]{1,3}$/.test(key.trim())) {
    const index = columnNumber(key.trim()) - firstColumn
    if (index >= 0) {
      return index
    }
  }
  throw new GoogleToolError(
    `No column "${key}". Use a header from row 1 (${header.filter(Boolean).join(', ') || 'none'}) or a column letter.`
  )
}

const sameRow = (row: Cell[], header: string[]) =>
  header.length > 0 &&
  row.length === header.length &&
  row.every((cell, i) => asText(cell).trim() === header[i])

/** Text that would start a formula stays text (a leading apostrophe), unless formulas are wanted. */
export function cellsForInput(values: Cell[][], formulas: boolean): Cell[][] {
  return values.map((row) =>
    row.map((cell) =>
      !formulas &&
      typeof cell === 'string' &&
      /^[=+\-@]/.test(cell) &&
      !/^[+-]?\d+(\.\d+)?$/.test(cell)
        ? `'${cell}`
        : cell
    )
  )
}
