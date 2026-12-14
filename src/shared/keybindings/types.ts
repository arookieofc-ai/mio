import type { KeybindingCoreIds1 } from './definitions-core-1'
import type { KeybindingCoreIds2 } from './definitions-core-2'
import type { KeybindingCoreIds3 } from './definitions-core-3'
import type { KeybindingCoreIds4 } from './definitions-core-4'
import type { KeybindingReasonCode } from './keybinding-diagnostic-copy'
import type { TuiAgent } from '../agent-launch/catalog/tui-agent'

export type KeybindingScope =
  | 'global'
  | 'tabs'
  | 'terminal'
  | 'browser'
  | 'editor'
  | 'fileExplorer'
  | 'composer'
  | 'chat'
  | 'settings'
  | 'botItem'

export type KeybindingContext = 'app' | 'terminal' | 'browser'

export type KeybindingPlatform = 'darwin' | 'linux' | 'win32'

export type TerminalShortcutPolicy = 'mio-first' | 'terminal-first'

export type KeybindingMatchOptions = {
  context?: KeybindingContext
  terminalShortcutPolicy?: TerminalShortcutPolicy
}

export type AgentTabActionId = `tab.newAgent.${TuiAgent}`
export type PluginKeybindingActionId = `plugin:${string}`

export type KeybindingActionId =
  | KeybindingCoreIds1
  | KeybindingCoreIds2
  | KeybindingCoreIds3
  | KeybindingCoreIds4
  | AgentTabActionId
  | PluginKeybindingActionId

export type KeybindingOverrides = Partial<Record<KeybindingActionId, string[]>>

export type KeybindingFileDiagnostic = {
  severity: 'warning' | 'error'
  message: string
  actionId?: string
  section?: string
  /** Semantic id of `message`; renderers translate by it and fall back to `message`. */
  code?: string
  params?: Record<string, string | number>
  /** Code of params.reason when that reason is an Mio sentence, not verbatim text. */
  reasonCode?: string
  /** Actions named by a conflict diagnostic, so renderers can show localized titles. */
  actionIds?: string[]
}

export type KeybindingFileSnapshot = {
  path: string
  platform: KeybindingPlatform
  exists: boolean
  overrides: KeybindingOverrides
  defaultOverrides?: KeybindingOverrides
  commonOverrides: KeybindingOverrides
  platformOverrides: Partial<Record<KeybindingPlatform, KeybindingOverrides>>
  diagnostics: KeybindingFileDiagnostic[]
}

export type PlatformBindings = {
  darwin: readonly string[]
  linux: readonly string[]
  win32: readonly string[]
}

export type KeybindingDefinition = {
  id: KeybindingActionId
  title: string
  group: string
  scope: KeybindingScope
  searchKeywords: readonly string[]
  defaultBindings: PlatformBindings
  allowInTerminal?: boolean
  // Leaving it out means a focused text field keeps every key.
  allowInTextField?: 'non-default-chords'
  // The chat prompt mirrors the terminal, so it yields even the default chords.
  runsInChatPrompt?: boolean
  allowBareKeybindings?: boolean
  allowShiftOnlyKeybindings?: boolean
  conflictGroup?: string
  conflictGroups?: readonly KeybindingScope[]
  implicitDefaultYields?: boolean
}

export type ModifierToken = 'Mod' | 'Cmd' | 'Ctrl' | 'Alt' | 'Shift'
export type PhysicalModifierToken = Exclude<ModifierToken, 'Mod'>

export type KeybindingInput = {
  key?: string
  code?: string
  alt?: boolean
  meta?: boolean
  control?: boolean
  shift?: boolean
  altKey?: boolean
  metaKey?: boolean
  ctrlKey?: boolean
  shiftKey?: boolean
  altGraph?: boolean
  getModifierState?: (key: 'AltGraph') => boolean
  // Set only by the double-tap detector; always a physical token (never 'Mod').
  doubleTapModifier?: PhysicalModifierToken
}

export type ParsedKeybinding = {
  mod: boolean
  meta: boolean
  control: boolean
  alt: boolean
  shift: boolean
  key: string
  doubleTapModifier?: ModifierToken
}

export type NormalizeKeybindingOptions = {
  allowBareKeybindings?: boolean
  allowShiftOnlyKeybindings?: boolean
}

export type KeybindingValidationResult =
  | { ok: true; value: string }
  | { ok: false; error: string; errorCode?: KeybindingReasonCode }

export type KeybindingConflict = {
  binding: string
  actionIds: KeybindingActionId[]
}

export type FindKeybindingConflictOptions = {
  ignoredActionIds?: Iterable<KeybindingActionId>
  relevantActionIds?: Iterable<KeybindingActionId>
  /** Include native interception for Settings writes, diagnostics and inherited defaults; saved overrides use scope-only checks. */
  includeMainProcessInterception?: boolean
}
