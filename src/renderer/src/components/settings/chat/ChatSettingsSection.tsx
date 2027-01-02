import { useTranslate } from '@/i18n/use-translate'
import { AppearanceChatSection } from '../appearance/chat/AppearanceChatSection'
import { ChatBehaviorSetting } from './ChatBehaviorSetting'
import { ChatNamingSetting } from './ChatNamingSetting'
import { NativeChatInlineVisualsSetting } from './NativeChatInlineVisualsSetting'
import { SettingsSection } from '../section-layout/SettingsSection'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import { matchesSettingsSearch, type SettingsSearchEntry } from '../search/settings-search'
import type { SettingsBinding } from '@/components/settings/form-controls/settings-binding'
import type { SourceControlAiSettingsPatch } from '../../../../../shared/source-control/ai/settings/source-control-ai-settings-types'

import { useAppStore } from '../../../store/index'
import { getChatAppearanceSearchEntries } from '../appearance/chat/chat-appearance-search'
import { ChatTurnActivitySetting } from './ChatTurnActivitySetting'
import { getChatTurnActivityTitle } from './chat-turn-activity-search'
import { getChatBehaviorTitle } from './chat-behavior-search'
import { AgentDefaultSurfaceSection } from '../agents/surfaces/AgentDefaultSurfaceSection'
import { ChatAgentLaunchSettings } from './ChatAgentLaunchSettings'
import { getChatLaunchEntriesByKey } from './chat-launch-search'
import { SearchableSetting } from '../section-layout/SearchableSetting'
import type { SettingsHostScope } from '../host-scope/settings-host-scope'

export function ChatSettingsSection(
  props: SettingsBinding<void | Promise<void>> & {
    fontSuggestions?: string[]
    onRequestFontSuggestions?: () => void
    writeSourceControlAiSettings: (patch: SourceControlAiSettingsPatch) => Promise<void>
    onChatPromptDirtyChange?: (dirty: boolean) => void
    chatPromptDiscardSignal?: number
    hasUnsavedChatPromptChanges?: boolean
    searchEntries: SettingsSearchEntry[]
    showDesktopOnlySettings: boolean
    hostScope: SettingsHostScope
    isMounted: boolean
  }
): React.JSX.Element {
  const {
    settings,
    updateSettings,
    hasUnsavedChatPromptChanges = false,
    showDesktopOnlySettings
  } = props
  const binding = { settings, updateSettings }
  const t = useTranslate()
  const query = useAppStore((state) => state.settingsSearchQuery)
  const title = t('settings.appearance.chat.title', 'Chat UI')
  const appearanceTitle = t('auto.components.settings.Settings.2b4474780a', 'Appearance')
  const launchEntries = getChatLaunchEntriesByKey(t)
  const showAllBehavior = matchesSettingsSearch(query, [
    { title },
    { title: getChatBehaviorTitle(t) }
  ])
  return (
    <SettingsSection
      id="chat"
      title={title}
      description={t('settings.chat.description', 'Choose how chats look and behave.')}
      searchEntries={props.searchEntries}
      forceVisible={hasUnsavedChatPromptChanges}
    >
      {props.isMounted ? (
        <>
          {showDesktopOnlySettings ? (
            <>
              <SearchableSetting
                {...launchEntries.default}
                id={launchEntries.default.targetSectionId}
                className="max-w-none"
                forceVisible={matchesSettingsSearch(query, [{ title }])}
              >
                <AgentDefaultSurfaceSection settings={settings} presentation="switch" />
              </SearchableSetting>
              <SearchableSetting
                {...launchEntries.agents}
                id={launchEntries.agents.targetSectionId}
                className="max-w-none"
                forceVisible={matchesSettingsSearch(query, [{ title }])}
              >
                <ChatAgentLaunchSettings {...binding} />
              </SearchableSetting>
            </>
          ) : null}
          {matchesSettingsSearch(query, [{ title }, ...getChatAppearanceSearchEntries(t)]) ? (
            <SettingsGroup id="chat-appearance" title={appearanceTitle}>
              <AppearanceChatSection
                {...binding}
                fontSuggestions={props.fontSuggestions}
                onRequestFontSuggestions={props.onRequestFontSuggestions}
                forceVisiblePrimary={matchesSettingsSearch(query, [
                  { title },
                  { title: appearanceTitle }
                ])}
              />
            </SettingsGroup>
          ) : null}
          <ChatTurnActivitySetting
            {...binding}
            forceVisible={matchesSettingsSearch(query, [
              { title },
              { title: getChatTurnActivityTitle(t) }
            ])}
          />
          {showDesktopOnlySettings ? (
            <NativeChatInlineVisualsSetting
              {...binding}
              forceVisible={matchesSettingsSearch(query, [{ title }])}
            />
          ) : null}
          <ChatBehaviorSetting
            {...binding}
            hostScope={props.hostScope}
            forceVisible={showAllBehavior}
          />
          {showDesktopOnlySettings ? (
            <ChatNamingSetting
              key={props.chatPromptDiscardSignal}
              {...binding}
              writeSourceControlAiSettings={props.writeSourceControlAiSettings}
              onDirtyChange={props.onChatPromptDirtyChange}
              forceVisible={
                matchesSettingsSearch(query, [{ title }]) || hasUnsavedChatPromptChanges
              }
            />
          ) : null}
        </>
      ) : null}
    </SettingsSection>
  )
}
