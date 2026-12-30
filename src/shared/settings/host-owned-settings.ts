import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import type { GlobalSettings } from './global-settings-types'
import { DEFAULT_NATIVE_CHAT_IDLE_STOP_MINUTES } from '../native-chat/settings/native-chat-idle-stop'
import { HOST_OWNED_INTEGRATIONS, type HostOwnedIntegration } from './host-owned-integrations'
import {
  ProviderAccountOrderSchema,
  ProviderAccountOrderUpdateField
} from './provider-account-order-schema'
import {
  DEFAULT_TERMINAL_THEME_DARK,
  DEFAULT_TERMINAL_THEME_LIGHT,
  TERMINAL_THEME_NAME_MAX_LENGTH
} from '../terminal-themes/terminal-theme-defaults'

/** Settings a host reads for its own work, so Settings edits them on the host its picker names. */
const HostOwnedSettingsSchema = lazyZodSchema(() =>
  z.object({
    branchPrefix: z.enum(['git-username', 'custom', 'none']),
    branchPrefixCustom: z.string(),
    nestWorkspaces: z.boolean(),
    refreshLocalBaseRefOnWorktreeCreate: z.boolean(),
    localBaseRefSuggestionDismissed: z.boolean(),
    codexShareHistoryAcrossAccounts: z.boolean(),
    providerAccountOrder: ProviderAccountOrderSchema,
    automaticAccountSwitching: z.boolean(),
    manualAccountSwitchAt: z.partialRecord(
      z.enum(['claude', 'codex', 'antigravity']),
      z.number().finite().nonnegative()
    ),
    deleteChatHistoryWithWorkspace: z.boolean(),
    nativeChatAutoContinueAfterUsageLimit: z.boolean(),
    nativeChatIdleStopMinutes: z.number().min(0),
    nativeChatBackgroundCompaction: z.boolean(),
    nativeChatInheritShellEnvironment: z.boolean(),
    // Names are filtered when a chat starts (normalizeNativeChatShellEnvironmentVariables).
    nativeChatShellEnvironmentVariables: z.array(z.string()),
    // Launches the host starts itself (CLI, orchestration workers); desktop launches send their own.
    agentDefaultSurface: z.enum(['chat', 'terminal']),
    // Unbounded catalog check omitted so custom/plugin and newer-host theme IDs survive mixed versions.
    terminalThemeDark: z.string().max(TERMINAL_THEME_NAME_MAX_LENGTH),
    terminalThemeLight: z.string().max(TERMINAL_THEME_NAME_MAX_LENGTH),
    terminalUseSeparateLightTheme: z.boolean(),
    // Retired with Mio's Antigravity server; still accepted so older clients' updates don't fail.
    antigravityGoogleSignIn: z.enum(['auto', 'agy', 'mio']),
    antigravityServerAutoUpdateEnabled: z.boolean()
  } satisfies { [K in keyof GlobalSettings]?: z.ZodType<NonNullable<GlobalSettings[K]>> })
)

export type HostOwnedSettings = z.output<typeof HostOwnedSettingsSchema>
export type HostOwnedSettingKey = keyof HostOwnedSettings

/** What the host acts on when its profile has no value. */
const HOST_OWNED_SETTING_FALLBACKS: HostOwnedSettings = {
  branchPrefix: 'git-username',
  branchPrefixCustom: '',
  nestWorkspaces: true,
  refreshLocalBaseRefOnWorktreeCreate: false,
  localBaseRefSuggestionDismissed: false,
  codexShareHistoryAcrossAccounts: true,
  providerAccountOrder: {},
  automaticAccountSwitching: false,
  manualAccountSwitchAt: {},
  deleteChatHistoryWithWorkspace: false,
  nativeChatAutoContinueAfterUsageLimit: false,
  nativeChatIdleStopMinutes: DEFAULT_NATIVE_CHAT_IDLE_STOP_MINUTES,
  nativeChatBackgroundCompaction: false,
  nativeChatInheritShellEnvironment: true,
  nativeChatShellEnvironmentVariables: [],
  agentDefaultSurface: 'terminal',
  terminalThemeDark: DEFAULT_TERMINAL_THEME_DARK,
  terminalThemeLight: DEFAULT_TERMINAL_THEME_LIGHT,
  terminalUseSeparateLightTheme: true,
  antigravityGoogleSignIn: 'auto',
  antigravityServerAutoUpdateEnabled: true
}

export const HOST_OWNED_SETTING_KEYS: readonly HostOwnedSettingKey[] = [
  'branchPrefix',
  'branchPrefixCustom',
  'nestWorkspaces',
  'refreshLocalBaseRefOnWorktreeCreate',
  'localBaseRefSuggestionDismissed',
  'codexShareHistoryAcrossAccounts',
  'providerAccountOrder',
  'automaticAccountSwitching',
  'manualAccountSwitchAt',
  'deleteChatHistoryWithWorkspace',
  'nativeChatAutoContinueAfterUsageLimit',
  'nativeChatIdleStopMinutes',
  'nativeChatBackgroundCompaction',
  'nativeChatInheritShellEnvironment',
  'nativeChatShellEnvironmentVariables',
  'agentDefaultSurface',
  'terminalThemeDark',
  'terminalThemeLight',
  'terminalUseSeparateLightTheme',
  'antigravityGoogleSignIn',
  'antigravityServerAutoUpdateEnabled'
] as const

export type ManualAccountSwitchProvider = 'claude' | 'codex' | 'antigravity'

export function manualAccountSwitchAt(
  settings: Readonly<Record<string, unknown>>,
  provider: string
): number {
  if (provider !== 'claude' && provider !== 'codex' && provider !== 'antigravity') {
    return 0
  }
  const map = readHostOwnedSetting(settings, 'manualAccountSwitchAt')
  const value = map?.[provider]
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0
}

/** Records only a committed person-driven host pick; automatic switches must bypass this. */
export function markManualAccountSwitch(
  settings: Readonly<Record<string, unknown>>,
  provider: ManualAccountSwitchProvider,
  now = Date.now()
): { manualAccountSwitchAt: Record<ManualAccountSwitchProvider, number> } {
  const current = readHostOwnedSetting(settings, 'manualAccountSwitchAt') ?? {}
  const previous = manualAccountSwitchAt(settings, provider)
  return {
    manualAccountSwitchAt: {
      claude: current.claude ?? 0,
      codex: current.codex ?? 0,
      antigravity: current.antigravity ?? 0,
      [provider]: Math.max(previous + 1, now)
    }
  }
}

/** Optional fields for the strict settings.update schema. */
export const hostOwnedSettingUpdateShape = () => ({
  ...HostOwnedSettingsSchema.partial().shape,
  providerAccountOrder: ProviderAccountOrderUpdateField
})

/** A host's reported value, or undefined when an older host neither reports nor accepts the key. */
export function readHostOwnedSetting<K extends HostOwnedSettingKey>(
  settings: Readonly<Record<string, unknown>>,
  key: K
): HostOwnedSettings[K] | undefined {
  const parsed = HostOwnedSettingsSchema.shape[key].safeParse(settings[key])
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: shape[key] is the schema whose output is HostOwnedSettings[K]; TS cannot correlate the generic index.
  return parsed.success ? (parsed.data as HostOwnedSettings[K]) : undefined
}

/** The value the host acts on: its saved value, or the fallback when it has none. */
export function resolveHostOwnedSetting<K extends HostOwnedSettingKey>(
  settings: Readonly<Record<string, unknown>>,
  key: K
): HostOwnedSettings[K] {
  return readHostOwnedSetting(settings, key) ?? HOST_OWNED_SETTING_FALLBACKS[key]
}

/** Every key, always present, so a client can tell this host accepts it (settings.update is strict). */
export function projectHostOwnedSettings(
  settings: Readonly<Record<string, unknown>>
): HostOwnedSettings & { hostSettingWrites: readonly HostOwnedIntegration[] } {
  return {
    ...HostOwnedSettingsSchema.parse(
      Object.fromEntries(
        HOST_OWNED_SETTING_KEYS.map((key) => [key, resolveHostOwnedSetting(settings, key)])
      )
    ),
    hostSettingWrites: HOST_OWNED_INTEGRATIONS
  }
}
