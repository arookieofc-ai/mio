import { AutomaticAccountSwitchingSetting } from './AutomaticAccountSwitchingSetting'
import { getAutomaticSwitchSearchEntries } from './accounts-search'
import type { AccountsPaneSectionModel } from './accounts-pane-types'
import { matchesSettingsSearch } from '../search/settings-search'

export function AutomaticAccountSwitchingSection({
  model
}: {
  model: AccountsPaneSectionModel
}): React.JSX.Element | null {
  if (
    model.accountRuntime.runtime !== 'host' ||
    !matchesSettingsSearch(model.searchQuery, getAutomaticSwitchSearchEntries())
  ) {
    return null
  }
  return <AutomaticAccountSwitchingSetting key="automatic-switch" model={model} />
}
