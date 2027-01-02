import { uiCollator } from '@/i18n/ui-intl-formatters'
import {
  includesComposedSearchText,
  toSearchWords
} from '../../../../../../shared/quick-open/composed-search-text'
const NUMERIC_COLLATION: Intl.CollatorOptions = { numeric: true }
export type CsvInspectionSort = { column: number; direction: 'ascending' | 'descending' }

export function csvInspectionRows(
  rows: readonly string[][],
  filter: string,
  sort: CsvInspectionSort | null,
  intlLocale?: string
): number[] | null {
  const searchWords = toSearchWords(filter)
  if (searchWords.length === 0 && !sort) {
    return null
  }
  const result: number[] = []
  for (let row = 1; row < rows.length; row += 1) {
    if (
      searchWords.every((word) =>
        rows[row]!.some((cell) => includesComposedSearchText(cell.toLocaleLowerCase(), word))
      )
    ) {
      result.push(row)
    }
  }
  if (sort) {
    const collator = uiCollator(NUMERIC_COLLATION, intlLocale)
    const direction = sort.direction === 'ascending' ? 1 : -1
    result.sort(
      (a, b) =>
        direction * collator.compare(rows[a]?.[sort.column] ?? '', rows[b]?.[sort.column] ?? '') ||
        a - b
    )
  }
  return result
}

export function csvSourceRow(viewRow: number, inspectionRows: readonly number[] | null): number {
  return viewRow === 0 ? 0 : inspectionRows ? (inspectionRows[viewRow - 1] ?? -1) : viewRow
}
