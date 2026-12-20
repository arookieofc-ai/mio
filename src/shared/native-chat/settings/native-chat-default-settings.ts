import type { GlobalSettings } from '../../settings/global-settings-types'
import { DEFAULT_NATIVE_CHAT_IDLE_STOP_MINUTES } from './native-chat-idle-stop'

export const DEFAULT_NATIVE_CHAT_SETTINGS = {
  nativeChatResumeWorkOnRestart: true,
  nativeChatQueueFollowUps: true,
  nativeChatAutoContinueAfterUsageLimit: true,
  automaticAccountSwitching: false,
  nativeChatAutoContinueAfterUsageLimitDefaultedOn: true,
  nativeChatIdleStopMinutes: DEFAULT_NATIVE_CHAT_IDLE_STOP_MINUTES,
  nativeChatBackgroundCompaction: false,
  nativeChatInlineVisuals: true,
  nativeChatLinkPreviews: true,
  nativeChatOpenedPullRequests: true,
  nativeChatScrollToLatestOnSend: true,
  nativeChatTurnDiffSummary: true,
  nativeChatInheritShellEnvironment: true,
  nativeChatShellEnvironmentVariables: [],
  nativeChatSessionOptions: {}
} satisfies Partial<GlobalSettings>
