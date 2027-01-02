import { SearchableSwitch } from '@/components/settings/form-controls/SearchableSwitch'
import type { SettingsBinding } from '@/components/settings/form-controls/settings-binding'
import { useTranslate } from '@/i18n/use-translate'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { AGENT_SESSION_USAGE_LIMIT_AUTO_CONTINUE_RUNTIME_CAPABILITY } from '../../../../../shared/agent-session/lifecycle/operations/agent-session-create-capabilities'
import {
  useChatSettingsOwnPermissions,
  useStructuredAgentSessionHostCapabilityState,
  useStructuredAgentSessionHostQueuesMessages
} from '@/runtime/native-chat/host-capabilities/structured-agent-session-host-capability'
import { useAppStore } from '../../../store/index'
import { ChatPermissionSetting } from './ChatPermissionSetting'
import { NativeChatShellEnvironmentSetting } from './NativeChatShellEnvironmentSetting'
import { NativeChatIdleStopSetting } from './NativeChatIdleStopSetting'
import { NativeChatSendShortcutSetting } from './NativeChatSendShortcutSetting'
import { getNativeChatSendShortcutLabel } from '@/lib/keyboard/native-chat-send-shortcut-label'
import { nativeChatSendShortcut } from '../../../../../shared/native-chat/input/composer/native-chat-send-shortcut'
import { SearchableSetting } from '../section-layout/SearchableSetting'
import { nativeChatQueueFollowUps } from '../../../../../shared/native-chat/input/composer/native-chat-follow-up-behavior'
import {
  nativeChatMarksNewMessages,
  nativeChatScrollsToLatestOnSend,
  nativeChatShowsPromptSuggestions
} from '../../../../../shared/native-chat/settings/native-chat-appearance-settings'
import { needsPromptHistory } from '@/components/native-chat/prompt-history/prompt-history-offer'
import { setPromptHistoryEnabled } from '@/components/native-chat/prompt-history/prompt-history'
import { SettingsSwitchRow } from '../form-controls/SettingsFormControls'
import type { SettingsHostScope } from '../host-scope/settings-host-scope'
import { NativeChatHostSwitchSetting } from './NativeChatHostSwitchSetting'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import { getChatBehaviorEntriesByKey, getChatBehaviorTitle } from './chat-behavior-search'
import { getChatPermissionSearchEntry } from './chat-permission-search'
import { matchesSettingsSearch } from '../search/settings-search'

// Edit this machine’s runtime; older paired hosts ignore queueing and send follow-ups immediately.
const STRUCTURED_CHAT_HOST: RuntimeClientTarget = { kind: 'local' }

type ChatBehaviorSettingProps = SettingsBinding & {
  /** The host picked in Settings; host-run switches read and write it. */
  hostScope: SettingsHostScope
  forceVisible?: boolean
}

export function ChatBehaviorSetting({
  settings,
  updateSettings,
  hostScope,
  forceVisible = false
}: ChatBehaviorSettingProps): React.JSX.Element | null {
  const binding = { settings, updateSettings }
  const t = useTranslate()
  const typedPermissions = useChatSettingsOwnPermissions()
  const query = useAppStore((state) => state.settingsSearchQuery)
  // A host without the capability ignores the preference; the choice would do nothing.
  const hostQueuesMessages = useStructuredAgentSessionHostQueuesMessages(STRUCTURED_CHAT_HOST)
  const hostContinuesUsageLimits =
    useStructuredAgentSessionHostCapabilityState(
      hostScope.target,
      AGENT_SESSION_USAGE_LIMIT_AUTO_CONTINUE_RUNTIME_CAPABILITY
    ) === 'supported'
  const entries = getChatBehaviorEntriesByKey()
  const promptHistoryOffered = needsPromptHistory(settings)
  const rows = [
    ...(settings.nativeChatPermissionMode !== undefined
      ? [getChatPermissionSearchEntry(typedPermissions)]
      : []),
    entries.resumeOnRestart,
    entries.idleStop,
    ...(hostContinuesUsageLimits ? [entries.autoContinueAfterUsageLimit] : []),
    entries.backgroundCompaction,
    entries.sendShortcut,
    ...(hostQueuesMessages ? [entries.queueFollowUps] : []),
    entries.scrollToLatestOnSend,
    entries.markNewMessages,
    entries.linkPreviews,
    entries.composerSpellcheck,
    ...(promptHistoryOffered ? [entries.promptHistory] : []),
    entries.promptSuggestions,
    entries.shellEnvironment
  ]
  if (!forceVisible && !matchesSettingsSearch(query, rows)) {
    return null
  }
  const resumeOnRestartEnabled = settings.nativeChatResumeWorkOnRestart === true
  const sendShortcut = nativeChatSendShortcut(settings)
  const queueFollowUps = nativeChatQueueFollowUps(settings)
  const scrollToLatestOnSend = nativeChatScrollsToLatestOnSend(settings)
  const markNewMessages = nativeChatMarksNewMessages(settings)
  const linkPreviewsEnabled = settings.nativeChatLinkPreviews !== false
  const composerSpellcheckEnabled = settings.nativeChatComposerSpellcheck !== false
  const promptHistoryEnabled = settings.nativeChatPromptHistory !== false
  const promptSuggestions = nativeChatShowsPromptSuggestions(settings)
  return (
    <SettingsGroup id="chat-behavior" title={getChatBehaviorTitle(t)}>
      <ChatPermissionSetting {...binding} forceVisible={forceVisible} />
      <SearchableSwitch
        {...entries.resumeOnRestart}
        id={entries.resumeOnRestart.targetSectionId}
        forceVisible={forceVisible}
        className="max-w-none"
        checked={resumeOnRestartEnabled}
        ariaLabel={t(
          'auto.components.settings.ExperimentalPane.nativeChat.resumeToggleLabel',
          'Toggle automatic resume after a restart'
        )}
        onChange={() => updateSettings({ nativeChatResumeWorkOnRestart: !resumeOnRestartEnabled })}
      />
      <SearchableSetting
        {...entries.idleStop}
        id={entries.idleStop.targetSectionId}
        forceVisible={forceVisible}
        className="max-w-none"
      >
        <NativeChatIdleStopSetting
          {...binding}
          hostScope={hostScope}
          title={entries.idleStop.title}
          description={entries.idleStop.description}
        />
      </SearchableSetting>
      {hostContinuesUsageLimits ? (
        <SearchableSetting
          {...entries.autoContinueAfterUsageLimit}
          id={entries.autoContinueAfterUsageLimit.targetSectionId}
          forceVisible={forceVisible}
          className="max-w-none"
        >
          <NativeChatHostSwitchSetting
            settingKey="nativeChatAutoContinueAfterUsageLimit"
            settings={settings}
            hostScope={hostScope}
            ariaLabel={t(
              'components.settings.nativeChat.usageLimitContinueToggleLabel',
              'Toggle continuing chats when a usage limit resets'
            )}
            label={entries.autoContinueAfterUsageLimit.title}
            description={entries.autoContinueAfterUsageLimit.description}
          />
        </SearchableSetting>
      ) : null}
      <SearchableSetting
        {...entries.backgroundCompaction}
        id={entries.backgroundCompaction.targetSectionId}
        forceVisible={forceVisible}
        className="max-w-none"
      >
        <NativeChatHostSwitchSetting
          settings={settings}
          hostScope={hostScope}
          settingKey="nativeChatBackgroundCompaction"
          label={entries.backgroundCompaction.title}
          description={entries.backgroundCompaction.description}
          ariaLabel={t(
            'components.settings.nativeChat.backgroundCompactionToggleLabel',
            'Toggle background compaction'
          )}
        />
      </SearchableSetting>
      <SearchableSetting
        {...entries.sendShortcut}
        id={entries.sendShortcut.targetSectionId}
        forceVisible={forceVisible}
        className="max-w-none"
      >
        <NativeChatSendShortcutSetting
          {...binding}
          title={entries.sendShortcut.title}
          description={entries.sendShortcut.description}
        />
      </SearchableSetting>
      {hostQueuesMessages ? (
        <SearchableSetting
          {...entries.queueFollowUps}
          id={entries.queueFollowUps.targetSectionId}
          forceVisible={forceVisible}
          className="max-w-none"
        >
          <SettingsSwitchRow
            label={entries.queueFollowUps.title}
            description={
              sendShortcut === 'enter'
                ? entries.queueFollowUps.description
                : t(
                    'components.settings.nativeChat.followUpBehaviorShortcutCopy',
                    'Hold messages and images until the turn ends. {{shortcut}} reverses this for one message. With an empty box, it sends the first queued message now.',
                    { shortcut: getNativeChatSendShortcutLabel(sendShortcut, 'alternate') }
                  )
            }
            checked={queueFollowUps}
            ariaLabel={entries.queueFollowUps.title}
            onChange={() => updateSettings({ nativeChatQueueFollowUps: !queueFollowUps })}
          />
        </SearchableSetting>
      ) : null}
      <SearchableSwitch
        {...entries.scrollToLatestOnSend}
        id={entries.scrollToLatestOnSend.targetSectionId}
        forceVisible={forceVisible}
        className="max-w-none"
        checked={scrollToLatestOnSend}
        onChange={() => updateSettings({ nativeChatScrollToLatestOnSend: !scrollToLatestOnSend })}
      />
      <SearchableSwitch
        {...entries.markNewMessages}
        id={entries.markNewMessages.targetSectionId}
        forceVisible={forceVisible}
        className="max-w-none"
        checked={markNewMessages}
        onChange={() => updateSettings({ nativeChatMarkNewMessages: !markNewMessages })}
      />
      <SearchableSwitch
        {...entries.linkPreviews}
        id={entries.linkPreviews.targetSectionId}
        forceVisible={forceVisible}
        className="max-w-none"
        checked={linkPreviewsEnabled}
        ariaLabel={t(
          'components.settings.nativeChat.linkPreviewsToggleLabel',
          'Toggle link previews'
        )}
        onChange={() => updateSettings({ nativeChatLinkPreviews: !linkPreviewsEnabled })}
      />
      <SearchableSwitch
        {...entries.composerSpellcheck}
        id={entries.composerSpellcheck.targetSectionId}
        forceVisible={forceVisible}
        className="max-w-none"
        checked={composerSpellcheckEnabled}
        onChange={() =>
          updateSettings({ nativeChatComposerSpellcheck: !composerSpellcheckEnabled })
        }
      />
      {promptHistoryOffered ? (
        <SearchableSwitch
          {...entries.promptHistory}
          id={entries.promptHistory.targetSectionId}
          forceVisible={forceVisible}
          className="max-w-none"
          checked={promptHistoryEnabled}
          onChange={() => void setPromptHistoryEnabled(!promptHistoryEnabled)}
        />
      ) : null}
      <SearchableSwitch
        {...entries.promptSuggestions}
        id={entries.promptSuggestions.targetSectionId}
        forceVisible={forceVisible}
        className="max-w-none"
        checked={promptSuggestions}
        onChange={() => updateSettings({ nativeChatPromptSuggestions: !promptSuggestions })}
      />
      <SearchableSetting
        {...entries.shellEnvironment}
        id={entries.shellEnvironment.targetSectionId}
        forceVisible={forceVisible}
        className="max-w-none"
      >
        <NativeChatShellEnvironmentSetting {...binding} hostScope={hostScope} />
      </SearchableSetting>
    </SettingsGroup>
  )
}
