import React from 'react'
import type { AutomationHostCatalogEntry } from '../hosts/automation-host-catalog-types'
import type { AutomationListArrowKey } from './automation-list-keyboard-navigation'
import { clampAutomationListSearchQueryInput } from './automation-list-search-query'
import type { AutomationListFilter } from './automation-list-view'
import { AutomationListSearchField } from './AutomationListSearchField'
import { AutomationListFilterMenu } from './AutomationListFilterMenu'

type AutomationListToolbarProps = {
  listSearchQuery: string
  isListSearchQueryTooLarge: boolean
  onListSearchQueryChange: (query: string) => void
  onSearchArrowNavigate: (key: AutomationListArrowKey) => void
  onSearchEnter: () => void
  listFilter: AutomationListFilter
  onListFilterChange: (filter: AutomationListFilter) => void
  hostEntries: readonly AutomationHostCatalogEntry[]
}

export function AutomationListToolbar(props: AutomationListToolbarProps): React.JSX.Element {
  const { onListSearchQueryChange } = props
  return (
    <>
      <AutomationListFilterMenu
        filter={props.listFilter}
        onChange={props.onListFilterChange}
        hostEntries={props.hostEntries}
      />
      <AutomationListSearchField
        query={props.listSearchQuery}
        isTooLarge={props.isListSearchQueryTooLarge}
        onQueryChange={(query) =>
          onListSearchQueryChange(clampAutomationListSearchQueryInput(query))
        }
        onClear={() => onListSearchQueryChange('')}
        onArrowNavigate={props.onSearchArrowNavigate}
        onEnter={props.onSearchEnter}
      />
    </>
  )
}
