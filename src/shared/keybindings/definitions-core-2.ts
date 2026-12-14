import { DEFINITION_GROUP_SCOPES } from './definition-group-scopes'
import type { KeybindingDefinition } from './types'
import {
  defineCoreKeybindings,
  platformBindings,
  platformBindingsWithMacOverride
} from './definitions-support'

const definitions = defineCoreKeybindings({
  'floatingWorkspace.minimize': {
    title: 'Minimize Floating Workspace Panel',
    ...DEFINITION_GROUP_SCOPES.global,
    searchKeywords: [
      'shortcut',
      'floating',
      'workspace',
      'panel',
      'floating workspace',
      'workspace panel',
      'minimize',
      'hide'
    ],
    // Why: unbound everywhere since floatingTerminal.toggle owns show/hide; this exists only for an explicit user-bound "hide panel" shortcut.
    defaultBindings: platformBindingsWithMacOverride([]),
    allowInTerminal: true
  },
  'zoom.in': {
    title: 'Zoom In',
    ...DEFINITION_GROUP_SCOPES.global,
    searchKeywords: ['shortcut', 'zoom', 'in', 'scale'],
    defaultBindings: platformBindings(['Mod+Equal', 'Mod+Shift+Plus', 'Mod+NumpadAdd'])
  },
  'zoom.out': {
    title: 'Zoom Out',
    ...DEFINITION_GROUP_SCOPES.global,
    searchKeywords: ['shortcut', 'zoom', 'out', 'scale'],
    defaultBindings: platformBindings(['Mod+Minus', 'Mod+NumpadSubtract'])
  },
  'zoom.reset': {
    title: 'Reset Size',
    ...DEFINITION_GROUP_SCOPES.global,
    searchKeywords: ['shortcut', 'zoom', 'reset', 'size', 'actual'],
    defaultBindings: platformBindings(['Mod+0'])
  },
  'worktree.history.back': {
    title: 'Worktree History Back',
    ...DEFINITION_GROUP_SCOPES.global,
    searchKeywords: ['shortcut', 'worktree', 'history', 'back'],
    defaultBindings: platformBindings(['Mod+Alt+ArrowLeft'])
  },
  'worktree.history.forward': {
    title: 'Worktree History Forward',
    ...DEFINITION_GROUP_SCOPES.global,
    searchKeywords: ['shortcut', 'worktree', 'history', 'forward'],
    defaultBindings: platformBindings(['Mod+Alt+ArrowRight'])
  },
  'tab.newTerminal': {
    title: 'New terminal tab',
    ...DEFINITION_GROUP_SCOPES.tabs,
    searchKeywords: ['shortcut', 'tab', 'terminal', 'new'],
    defaultBindings: platformBindings(['Mod+T'])
  },
  'tab.newAgent': {
    title: 'New agent tab (default agent)',
    ...DEFINITION_GROUP_SCOPES.tabs,
    searchKeywords: ['shortcut', 'tab', 'agent', 'new', 'default', 'launch'],
    // Why: macOS only — Windows Ctrl+Alt is AltGr and Linux Ctrl+Alt+T is the desktop "open terminal", so no safe default there.
    defaultBindings: platformBindingsWithMacOverride(['Mod+Alt+T'])
  },
  'tab.newBrowser': {
    title: 'New browser tab',
    ...DEFINITION_GROUP_SCOPES.tabs,
    searchKeywords: ['shortcut', 'tab', 'browser', 'new'],
    defaultBindings: platformBindings(['Mod+Shift+B'])
  },
  'tab.newBrowserSplitRight': {
    title: 'New browser tab in right split',
    ...DEFINITION_GROUP_SCOPES.tabs,
    searchKeywords: ['shortcut', 'tab', 'browser', 'new', 'split', 'right', 'side', 'pane'],
    // Why: macOS only — Ctrl+Alt+letter is AltGr text input on Windows/Linux.
    defaultBindings: platformBindingsWithMacOverride(['Mod+Alt+B'])
  },
  'tab.newSimulator': {
    title: 'New mobile emulator tab',
    ...DEFINITION_GROUP_SCOPES.tabs,
    searchKeywords: ['shortcut', 'tab', 'simulator', 'emulator', 'mobile', 'ios', 'new'],
    // Why: keep explorer on Mod+Shift+E (VS Code muscle memory); emulator is macOS-only and less common, so it yields to a free chord (#8533).
    defaultBindings: platformBindingsWithMacOverride(['Mod+Alt+Shift+E'])
  },
  'tab.newMarkdown': {
    title: 'New markdown tab',
    ...DEFINITION_GROUP_SCOPES.tabs,
    searchKeywords: ['shortcut', 'tab', 'markdown', 'file', 'new'],
    defaultBindings: platformBindings(['Mod+Shift+M'])
  },
  'tab.openMarkdown': {
    title: 'Open markdown tab',
    ...DEFINITION_GROUP_SCOPES.tabs,
    searchKeywords: ['shortcut', 'tab', 'markdown', 'file', 'open'],
    defaultBindings: platformBindings(['Mod+Shift+O'])
  },
  'tab.close': {
    title: 'Close active tab',
    ...DEFINITION_GROUP_SCOPES.tabs,
    searchKeywords: ['shortcut', 'close', 'tab', 'pane'],
    defaultBindings: platformBindings(['Mod+W'])
  },
  'tab.closeAll': {
    title: 'Close all editor tabs',
    ...DEFINITION_GROUP_SCOPES.tabs,
    searchKeywords: ['shortcut', 'close', 'all', 'tabs', 'files', 'editors'],
    defaultBindings: platformBindings(['Mod+Alt+W'])
  },
  'tab.rename': {
    title: 'Rename active tab',
    ...DEFINITION_GROUP_SCOPES.tabs,
    conflictGroup: 'workspace-shell',
    searchKeywords: ['shortcut', 'tab', 'rename', 'title', 'label'],
    // Why: macOS only — Cmd+R is free in app/terminal focus; on Windows/Linux Ctrl+R is shell reverse-search, so left unbound.
    defaultBindings: platformBindingsWithMacOverride(['Mod+R'])
  },
  'tab.reopenClosed': {
    title: 'Reopen closed tab',
    ...DEFINITION_GROUP_SCOPES.tabs,
    searchKeywords: ['shortcut', 'tab', 'reopen', 'restore', 'closed'],
    defaultBindings: platformBindings(['Mod+Shift+T'])
  },
  'tab.nextSameType': {
    title: 'Next tab (same type)',
    ...DEFINITION_GROUP_SCOPES.tabNavigation,
    searchKeywords: ['shortcut', 'tab', 'next', 'switch', 'cycle'],
    // Why: the widespread "switch tab" chord (Mod+Shift+Bracket) now drives all-types cycling; same-type moved to Mod+Alt for new installs.
    defaultBindings: platformBindings(['Mod+Alt+BracketRight'])
  },
  'tab.previousSameType': {
    title: 'Previous tab (same type)',
    ...DEFINITION_GROUP_SCOPES.tabNavigation,
    searchKeywords: ['shortcut', 'tab', 'previous', 'switch', 'cycle'],
    defaultBindings: platformBindings(['Mod+Alt+BracketLeft'])
  },
  'tab.nextAllTypes': {
    title: 'Next tab (all types)',
    ...DEFINITION_GROUP_SCOPES.tabNavigation,
    searchKeywords: ['shortcut', 'tab', 'next', 'switch', 'cycle', 'all', 'any'],
    defaultBindings: platformBindings(['Mod+Shift+BracketRight'])
  },
  'tab.previousAllTypes': {
    title: 'Previous tab (all types)',
    ...DEFINITION_GROUP_SCOPES.tabNavigation,
    searchKeywords: ['shortcut', 'tab', 'previous', 'switch', 'cycle', 'all', 'any'],
    defaultBindings: platformBindings(['Mod+Shift+BracketLeft'])
  },
  'tab.previousRecent': {
    title: 'Previous recent tab',
    ...DEFINITION_GROUP_SCOPES.tabNavigation,
    searchKeywords: ['shortcut', 'tab', 'recent', 'mru', 'switch', 'last used'],
    defaultBindings: platformBindings(['Ctrl+Tab']),
    allowInTerminal: true
  },
  'tab.nextTerminal': {
    title: 'Next terminal tab',
    ...DEFINITION_GROUP_SCOPES.tabNavigation,
    searchKeywords: ['shortcut', 'tab', 'terminal', 'next', 'switch'],
    defaultBindings: platformBindings(['Ctrl+PageDown']),
    allowInTerminal: true
  },
  'tab.previousTerminal': {
    title: 'Previous terminal tab',
    ...DEFINITION_GROUP_SCOPES.tabNavigation,
    searchKeywords: ['shortcut', 'tab', 'terminal', 'previous', 'switch'],
    defaultBindings: platformBindings(['Ctrl+PageUp']),
    allowInTerminal: true
  },
  'tab.selectByIndex': {
    title: 'Select Tab 1–9',
    ...DEFINITION_GROUP_SCOPES.tabNavigation,
    // Separate workspace/tab digit conflict groups allow modifier swaps; resolveWindowShortcutAction checks workspace ranges first.
    searchKeywords: ['shortcut', 'tab', 'select', 'switch', 'number', 'digit', '1-9', 'index'],
    // Why: representative chord for the 1-9 range (see workspace.selectByIndex); each platform avoids the workspace-jump chord (Mod+1-9).
    defaultBindings: platformBindingsWithMacOverride(['Ctrl+1'], ['Alt+1'])
  },
  'tab.openQuickCommandsMenu': {
    title: 'Toggle Quick Commands menu',
    group: 'Quick Commands',
    scope: 'tabs',
    // Why: this tab-scoped action is also routed through the main-window allowlist, so Settings must warn when it shadows global chords.
    conflictGroup: 'global',
    searchKeywords: ['shortcut', 'quick', 'command', 'menu', 'tab', 'group', 'toggle'],
    defaultBindings: platformBindings([])
  },
  'browser.find': {
    title: 'Find in Browser',
    ...DEFINITION_GROUP_SCOPES.browser,
    searchKeywords: ['shortcut', 'browser', 'find', 'search'],
    defaultBindings: platformBindings(['Mod+F'])
  },
  'browser.back': {
    title: 'Go Back in Browser',
    ...DEFINITION_GROUP_SCOPES.browser,
    searchKeywords: ['shortcut', 'browser', 'history', 'back', 'previous'],
    defaultBindings: platformBindingsWithMacOverride(['Mod+BracketLeft'], ['Alt+ArrowLeft'])
  },
  'browser.forward': {
    title: 'Go Forward in Browser',
    ...DEFINITION_GROUP_SCOPES.browser,
    searchKeywords: ['shortcut', 'browser', 'history', 'forward', 'next'],
    defaultBindings: platformBindingsWithMacOverride(['Mod+BracketRight'], ['Alt+ArrowRight'])
  },
  'browser.showHistory': {
    title: 'Show Browser History',
    ...DEFINITION_GROUP_SCOPES.browser,
    searchKeywords: ['shortcut', 'browser', 'history', 'visited', 'clear'],
    // Why Chrome's split: Ctrl+Y is redo (and readline yank) in pages on Linux/Windows.
    defaultBindings: platformBindingsWithMacOverride(['Mod+Y'], ['Mod+H'])
  }
})

export type KeybindingCoreIds2 = (typeof definitions)[number]['id']
export const KEYBINDING_DEFINITION_CORE_2: readonly KeybindingDefinition[] = definitions
