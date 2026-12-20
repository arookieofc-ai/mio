/** Presentation fields common to saved terminal rows and tab-bar entries. */
export const TAB_DISPLAY_FIELDS = [
  'aiVaultTitle',
  'quickCommandLabel',
  'isPinned',
  'viewMode'
] as const
export const TAB_BAR_ONLY_FIELDS = [
  'isPreview',
  'agentSessionAgent',
  'isSubagent',
  'chatPanelDocked'
] as const
export const TAB_BAR_DISPLAY_FIELDS = [...TAB_DISPLAY_FIELDS, ...TAB_BAR_ONLY_FIELDS] as const
export const TERMINAL_ROW_DISPLAY_FIELDS = [...TAB_DISPLAY_FIELDS, 'generatedTitle'] as const

/** The explicit optional display fields carried by layout.subscribe. */
export const PUBLISHED_TAB_DISPLAY_FIELDS = ['generatedTitle', ...TAB_BAR_DISPLAY_FIELDS] as const

export const TERMINAL_STARTUP_FIELDS = [
  'shellOverride',
  'forceHostRuntime',
  'startupCwd',
  'launchAgent'
] as const
export const TERMINAL_CREATION_FIELDS = ['defaultTitle', ...TERMINAL_STARTUP_FIELDS] as const
