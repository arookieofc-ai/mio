import { DEFINITION_GROUP_SCOPES } from './definition-group-scopes'
import type { KeybindingDefinition } from './types'
import {
  defineCoreKeybindings,
  platformBindings,
  platformBindingsWithMacOverride
} from './definitions-support'

const definitions = defineCoreKeybindings({
  'browser.reload': {
    title: 'Reload Browser Page',
    ...DEFINITION_GROUP_SCOPES.browser,
    searchKeywords: ['shortcut', 'browser', 'reload', 'refresh'],
    defaultBindings: platformBindings(['Mod+R'])
  },
  'browser.hardReload': {
    title: 'Hard Reload Browser Page',
    ...DEFINITION_GROUP_SCOPES.browser,
    searchKeywords: ['shortcut', 'browser', 'reload', 'refresh', 'cache'],
    defaultBindings: platformBindings(['Mod+Shift+R'])
  },
  'browser.focusAddressBar': {
    title: 'Focus Browser Address Bar',
    ...DEFINITION_GROUP_SCOPES.browser,
    searchKeywords: ['shortcut', 'browser', 'address', 'url', 'location'],
    defaultBindings: platformBindings(['Mod+L'])
  },
  'browser.grabElement': {
    title: 'Grab Page Element',
    ...DEFINITION_GROUP_SCOPES.browser,
    searchKeywords: ['shortcut', 'browser', 'grab', 'copy', 'element'],
    defaultBindings: platformBindings(['Mod+C'])
  },
  'browser.annotateElement': {
    title: 'Annotate Page Element',
    ...DEFINITION_GROUP_SCOPES.browser,
    searchKeywords: ['shortcut', 'browser', 'annotate', 'comment', 'element'],
    // Why: Ctrl+Shift+C is terminal copy on Linux/Windows, including web terminals in the page.
    defaultBindings: platformBindingsWithMacOverride(['Mod+Shift+C'], ['Alt+Shift+N'])
  },
  'editor.find': {
    title: 'Find in editor',
    ...DEFINITION_GROUP_SCOPES.editors,
    searchKeywords: ['shortcut', 'editor', 'find', 'search'],
    defaultBindings: platformBindings(['Mod+F'])
  },
  'editor.replace': {
    title: 'Replace in editor',
    ...DEFINITION_GROUP_SCOPES.editors,
    searchKeywords: ['shortcut', 'editor', 'replace', 'find', 'search'],
    // Why: match the source editor's native replace shortcut per platform.
    defaultBindings: platformBindingsWithMacOverride(['Mod+Alt+F'], ['Mod+H'])
  },
  'editor.save': {
    title: 'Save File',
    ...DEFINITION_GROUP_SCOPES.editors,
    searchKeywords: ['shortcut', 'editor', 'save'],
    defaultBindings: platformBindings(['Mod+S'])
  },
  'editor.markdownPreview': {
    title: 'Show Markdown Preview',
    ...DEFINITION_GROUP_SCOPES.editors,
    searchKeywords: ['shortcut', 'editor', 'markdown', 'preview'],
    defaultBindings: platformBindings(['Mod+Shift+V'])
  },
  'editor.toggleWordWrap': {
    title: 'Toggle Word Wrap',
    ...DEFINITION_GROUP_SCOPES.editors,
    searchKeywords: ['shortcut', 'editor', 'word wrap', 'wrap', 'long lines', 'soft wrap'],
    // Why: Alt+Z matches VS Code; bare Alt+letter is not AltGr, so it stays cross-platform (#9974).
    defaultBindings: platformBindings(['Alt+Z'])
  },
  'editor.toggleChangesView': {
    title: 'Toggle Changes View',
    ...DEFINITION_GROUP_SCOPES.editors,
    searchKeywords: ['shortcut', 'editor', 'changes', 'diff', 'diff viewer', 'uncommitted', 'edit'],
    // Why: unbound by default so it never collides with existing chords; users opt in via Settings.
    defaultBindings: platformBindings([])
  },
  'editor.copyContext': {
    title: 'Copy Context',
    ...DEFINITION_GROUP_SCOPES.editors,
    searchKeywords: ['shortcut', 'editor', 'copy', 'context'],
    defaultBindings: platformBindings(['Mod+Alt+C'])
  },
  // Why: F7 / Shift+F7 mirror VS Code / JetBrains diff-change nav; function keys are safe bare/Shift, so both opt into allowBareKeybindings.
  'editor.previousChange': {
    title: 'Go to Previous Change',
    ...DEFINITION_GROUP_SCOPES.editors,
    searchKeywords: ['shortcut', 'editor', 'diff', 'change', 'hunk', 'previous'],
    defaultBindings: platformBindings(['Shift+F7']),
    allowBareKeybindings: true
  },
  'editor.nextChange': {
    title: 'Go to Next Change',
    ...DEFINITION_GROUP_SCOPES.editors,
    searchKeywords: ['shortcut', 'editor', 'diff', 'change', 'hunk', 'next'],
    defaultBindings: platformBindings(['F7']),
    allowBareKeybindings: true
  },
  'editor.addReviewNote': {
    title: 'Add Review Note',
    ...DEFINITION_GROUP_SCOPES.editors,
    searchKeywords: ['shortcut', 'editor', 'markdown', 'note', 'comment', 'annotation', 'review'],
    // Why: Ctrl+Alt+letter is AltGr text input on Windows/Linux, so an editor default must not reserve chars like Polish `ń`.
    defaultBindings: platformBindings(['Mod+Shift+A'])
  },
  'sourceControl.sendReviewNotes': {
    title: 'Send Review Notes to Agent',
    ...DEFINITION_GROUP_SCOPES.global,
    // Global capture also fires in editors; include editor collisions such as Add Review Note in Settings warnings.
    conflictGroup: 'editor',
    searchKeywords: [
      'shortcut',
      'source control',
      'diff',
      'notes',
      'send',
      'agent',
      'review',
      'annotate'
    ],
    // Why: unbound by default so it never collides with existing chords; users opt in via Settings.
    defaultBindings: platformBindings([])
  },
  'fileExplorer.undo': {
    title: 'Undo file operation',
    ...DEFINITION_GROUP_SCOPES.fileExplorer,
    searchKeywords: ['shortcut', 'file explorer', 'undo'],
    defaultBindings: platformBindings(['Mod+Z'])
  },
  'fileExplorer.redo': {
    title: 'Redo file operation',
    ...DEFINITION_GROUP_SCOPES.fileExplorer,
    searchKeywords: ['shortcut', 'file explorer', 'redo'],
    defaultBindings: platformBindingsWithMacOverride(['Mod+Shift+Z'], ['Mod+Shift+Z', 'Ctrl+Y'])
  },
  'fileExplorer.copyPath': {
    title: 'Copy file path',
    ...DEFINITION_GROUP_SCOPES.fileExplorer,
    searchKeywords: ['shortcut', 'file explorer', 'copy', 'path'],
    defaultBindings: platformBindingsWithMacOverride(['Mod+Alt+C'], ['Alt+Shift+C'])
  },
  'fileExplorer.copyRelativePath': {
    title: 'Copy relative file path',
    ...DEFINITION_GROUP_SCOPES.fileExplorer,
    searchKeywords: ['shortcut', 'file explorer', 'copy', 'relative', 'path'],
    defaultBindings: platformBindings(['Mod+Alt+Shift+C'])
  },
  'fileExplorer.copyFiles': {
    title: 'Copy',
    ...DEFINITION_GROUP_SCOPES.fileExplorer,
    searchKeywords: ['shortcut', 'file explorer', 'copy', 'clipboard'],
    defaultBindings: platformBindings(['Mod+C'])
  },
  'fileExplorer.cutFiles': {
    title: 'Cut',
    ...DEFINITION_GROUP_SCOPES.fileExplorer,
    searchKeywords: ['shortcut', 'file explorer', 'cut', 'move', 'clipboard'],
    defaultBindings: platformBindings(['Mod+X'])
  },
  'fileExplorer.pasteFiles': {
    title: 'Paste Files',
    ...DEFINITION_GROUP_SCOPES.fileExplorer,
    searchKeywords: ['shortcut', 'file explorer', 'paste', 'clipboard'],
    defaultBindings: platformBindings(['Mod+V'])
  },
  'fileExplorer.moveToFolder': {
    title: 'Move to Folder',
    ...DEFINITION_GROUP_SCOPES.fileExplorer,
    searchKeywords: ['shortcut', 'file explorer', 'move', 'folder'],
    defaultBindings: platformBindings(['F6']),
    allowBareKeybindings: true
  },
  'fileExplorer.delete': {
    title: 'Delete file',
    ...DEFINITION_GROUP_SCOPES.fileExplorer,
    searchKeywords: ['shortcut', 'file explorer', 'delete', 'remove', 'trash'],
    defaultBindings: platformBindingsWithMacOverride(['Mod+Backspace', 'Delete'], ['Delete']),
    allowBareKeybindings: true
  },
  'fileExplorer.toggleDotfiles': {
    title: 'Toggle dotfiles',
    ...DEFINITION_GROUP_SCOPES.fileExplorer,
    searchKeywords: [
      'shortcut',
      'file explorer',
      'dotfiles',
      'hidden',
      'hidden files',
      'show',
      'hide',
      'toggle',
      'dot'
    ],
    // Why: matches macOS Finder (⌘⇧.); Linux Ctrl+H collides with browser.showHistory, and Windows Explorer has no built-in shortcut.
    defaultBindings: platformBindings(['Mod+Shift+Period'])
  },
  'settings.search': {
    title: 'Search Settings',
    group: 'Settings',
    scope: 'settings',
    searchKeywords: ['shortcut', 'settings', 'search', 'find'],
    defaultBindings: platformBindings(['Mod+F'])
  },
  'page.search': {
    title: 'Search this page',
    ...DEFINITION_GROUP_SCOPES.global,
    searchKeywords: ['shortcut', 'search', 'find', 'filter', 'tasks', 'skills', 'automations'],
    defaultBindings: platformBindings(['Mod+F'])
  },
  'terminal.copySelection': {
    title: 'Copy terminal selection',
    ...DEFINITION_GROUP_SCOPES.terminalPanes,
    searchKeywords: ['shortcut', 'terminal', 'copy', 'selection'],
    defaultBindings: platformBindingsWithMacOverride(['Mod+C'], ['Ctrl+Shift+C', 'Ctrl+C'])
  },
  'terminal.selectAll': {
    title: 'Select all terminal text',
    ...DEFINITION_GROUP_SCOPES.terminalPanes,
    searchKeywords: ['shortcut', 'terminal', 'select', 'all'],
    defaultBindings: platformBindingsWithMacOverride(['Mod+A'], ['Ctrl+Shift+A'])
  }
})

export type KeybindingCoreIds3 = (typeof definitions)[number]['id']
export const KEYBINDING_DEFINITION_CORE_3: readonly KeybindingDefinition[] = definitions
