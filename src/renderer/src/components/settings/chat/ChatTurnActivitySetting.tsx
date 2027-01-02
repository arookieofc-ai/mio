import { SearchableSwitch } from '@/components/settings/form-controls/SearchableSwitch'
import type { SettingsBinding } from '@/components/settings/form-controls/settings-binding'
import {
  nativeChatShowsCiResultLines,
  nativeChatShowsTurnDiffSummary
} from '../../../../../shared/native-chat/settings/native-chat-appearance-settings'
import { useAppStore } from '../../../store/index'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import { matchesSettingsSearch } from '../search/settings-search'
import {
  getChatTurnActivityEntriesByKey,
  getChatTurnActivityTitle
} from './chat-turn-activity-search'
import { useTranslate } from '../../../i18n/use-translate'

/** What a turn did, shown under its reply: each switch also has a Hide on its card. */
export function ChatTurnActivitySetting({
  settings,
  updateSettings,
  forceVisible = false
}: SettingsBinding & {
  forceVisible?: boolean
}): React.JSX.Element | null {
  const t = useTranslate()
  const query = useAppStore((state) => state.settingsSearchQuery)
  const entries = getChatTurnActivityEntriesByKey()
  if (!forceVisible && !matchesSettingsSearch(query, Object.values(entries))) {
    return null
  }
  const turnDiffsShown = nativeChatShowsTurnDiffSummary(settings)
  const openedPullRequestsShown = settings.nativeChatOpenedPullRequests !== false
  const ciResultLinesShown = nativeChatShowsCiResultLines(settings)
  return (
    <SettingsGroup id="chat-turn-activity" title={getChatTurnActivityTitle(t)}>
      <SearchableSwitch
        {...entries.turnDiffs}
        id={entries.turnDiffs.targetSectionId}
        forceVisible={forceVisible}
        className="max-w-none"
        checked={turnDiffsShown}
        onChange={() => updateSettings({ nativeChatTurnDiffSummary: !turnDiffsShown })}
      />
      <SearchableSwitch
        {...entries.openedPullRequests}
        id={entries.openedPullRequests.targetSectionId}
        forceVisible={forceVisible}
        className="max-w-none"
        checked={openedPullRequestsShown}
        onChange={() => updateSettings({ nativeChatOpenedPullRequests: !openedPullRequestsShown })}
      />
      <SearchableSwitch
        {...entries.ciResultLines}
        id={entries.ciResultLines.targetSectionId}
        forceVisible={forceVisible}
        className="max-w-none"
        checked={ciResultLinesShown}
        onChange={() => updateSettings({ nativeChatCiResultLines: !ciResultLinesShown })}
      />
    </SettingsGroup>
  )
}
