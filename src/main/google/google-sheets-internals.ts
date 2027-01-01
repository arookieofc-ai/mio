// Shared schema, parsing, and view helpers for the sheets read/write modules.
import { z } from 'zod'
import { lazyZodObject } from '../../shared/schema/lazy-zod-schema'
import type { SheetsWriteView } from '../../shared/google/google-files-types'
import { GoogleToolError, parseGoogleJson, type GoogleApi } from './google-api-client'
import { requireDriveId } from './google-drive-files'
export const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets'

export type Cell = string | number | boolean | null

export const SpreadsheetSchema = lazyZodObject(() => ({
  spreadsheetId: z.string(),
  spreadsheetUrl: z.string().optional(),
  properties: z.object({ title: z.string() }),
  sheets: z
    .array(
      z.object({
        properties: z.object({
          title: z.string(),
          gridProperties: z
            .object({ rowCount: z.number().optional(), columnCount: z.number().optional() })
            .optional()
        })
      })
    )
    .default([])
}))

export type Spreadsheet = z.infer<typeof SpreadsheetSchema>

export const ValuesSchema = lazyZodObject(() => ({
  range: z.string(),
  values: z.array(z.array(z.unknown())).default([])
}))

export const linkOf = (sheet: Spreadsheet) =>
  sheet.spreadsheetUrl ?? `https://docs.google.com/spreadsheets/d/${sheet.spreadsheetId}/edit`

export async function getSpreadsheet(api: GoogleApi, ref: string): Promise<Spreadsheet> {
  const id = requireDriveId(ref, 'spreadsheet')
  const url = new URL(`${SHEETS}/${encodeURIComponent(id)}`)
  url.searchParams.set(
    'fields',
    'spreadsheetId,spreadsheetUrl,properties.title,sheets.properties(title,gridProperties(rowCount,columnCount))'
  )
  const sheet = await api.find('sheets', url.toString(), parseGoogleJson(SpreadsheetSchema))
  if (!sheet) {
    throw new GoogleToolError(`No spreadsheet ${id} that ${api.email} can see.`)
  }
  return sheet
}

/** The tab asked for, matched as written or ignoring case; the first tab when none is named. */
export function pickTab(sheet: Spreadsheet, wanted: string | undefined): string {
  const titles = sheet.sheets.map((entry) => entry.properties.title)
  if (!wanted) {
    const first = titles[0]
    if (first === undefined) {
      throw new GoogleToolError('This spreadsheet has no tabs.')
    }
    return first
  }
  const found =
    titles.find((title) => title === wanted) ??
    titles.find((title) => title.toLowerCase() === wanted.toLowerCase())
  if (found === undefined) {
    throw new GoogleToolError(`No tab "${wanted}". Its tabs: ${titles.join(', ')}.`)
  }
  return found
}

export const valuesUrl = (id: string, range: string, suffix = '') =>
  new URL(`${SHEETS}/${encodeURIComponent(id)}/values/${encodeURIComponent(range)}${suffix}`)

export const asText = (value: unknown) =>
  value === null || value === undefined
    ? ''
    : typeof value === 'string'
      ? value
      : JSON.stringify(value)

export function written(
  api: GoogleApi,
  sheet: Spreadsheet,
  done: string,
  ranges: string[]
): SheetsWriteView {
  return {
    account: api.email,
    id: sheet.spreadsheetId,
    title: sheet.properties.title,
    link: linkOf(sheet),
    done,
    ranges
  }
}
