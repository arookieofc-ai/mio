import {
  includesComposedSearchText,
  toComposedSearchQuery
} from '../../../../src/shared/quick-open/composed-search-text'

export function filterPickerOptions<T extends { label: string; subtitle?: string }>(
  options: readonly T[],
  query: string
): T[] {
  const searchQuery = toComposedSearchQuery(query.trim())
  return options.filter((option) =>
    includesComposedSearchText(
      `${option.label} ${option.subtitle ?? ''}`.toLowerCase(),
      searchQuery
    )
  )
}
