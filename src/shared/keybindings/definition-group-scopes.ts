import type { KeybindingDefinition } from './types'

export const DEFINITION_GROUP_SCOPES = {
  global: { group: 'Global', scope: 'global' },
  tabs: { group: 'Tabs', scope: 'tabs' },
  tabNavigation: { group: 'Tab Navigation', scope: 'tabs' },
  browser: { group: 'Browser', scope: 'browser' },
  editors: { group: 'Editors', scope: 'editor' },
  fileExplorer: { group: 'File Explorer', scope: 'fileExplorer' },
  terminalPanes: { group: 'Terminal Panes', scope: 'terminal' },
  bots: { group: 'Bots', scope: 'botItem' }
} as const satisfies Record<string, Pick<KeybindingDefinition, 'group' | 'scope'>>
