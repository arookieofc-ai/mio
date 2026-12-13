import { keybindingMatchesAction, matchKeybindingDigitIndex } from './matching'
import type {
  KeybindingActionId,
  KeybindingInput,
  KeybindingMatchOptions,
  KeybindingOverrides
} from './types'

export type WindowShortcutInput = KeybindingInput & { type?: string }

export type WindowShortcutAction =
  | { type: 'zoom'; direction: 'in' | 'out' | 'reset' }
  | { type: 'openSettings' }
  | { type: 'forceReload' }
  | { type: 'toggleWorktreePalette' }
  | { type: 'toggleFloatingTerminal' }
  | { type: 'toggleLeftSidebar' }
  | { type: 'toggleRightSidebar' }
  | { type: 'openQuickOpen' }
  | { type: 'toggleQuickCommandsMenu' }
  | { type: 'openNewWorkspace' }
  | { type: 'openWorkspaceBoard' }
  | { type: 'openTasks' }
  | { type: 'toggleAgentDashboard' }
  | { type: 'switchRecentTab' }
  | { type: 'jumpToWorktreeIndex'; index: number }
  | { type: 'jumpToTabIndex'; index: number }
  | { type: 'worktreeHistoryNavigate'; direction: 'back' | 'forward' }
  | { type: 'dictationKeyDown' }

const WINDOW_SHORTCUT_ACTIONS = [
  ['worktree.history.back', { type: 'worktreeHistoryNavigate', direction: 'back' }],
  ['worktree.history.forward', { type: 'worktreeHistoryNavigate', direction: 'forward' }],
  ['floatingTerminal.toggle', { type: 'toggleFloatingTerminal' }],
  ['zoom.in', { type: 'zoom', direction: 'in' }],
  ['zoom.out', { type: 'zoom', direction: 'out' }],
  ['zoom.reset', { type: 'zoom', direction: 'reset' }],
  ['app.settings', { type: 'openSettings' }],
  ['app.forceReload', { type: 'forceReload' }],
  ['worktree.palette', { type: 'toggleWorktreePalette' }],
  ['sidebar.left.toggle', { type: 'toggleLeftSidebar' }],
  ['sidebar.right.toggle', { type: 'toggleRightSidebar' }],
  ['worktree.quickOpen', { type: 'openQuickOpen' }],
  // Route creation through main for inputs and guest pages, including the former Shift chord.
  ['workspace.create', { type: 'openNewWorkspace' }],
  ['workspace.openBoard', { type: 'openWorkspaceBoard' }],
  ['voice.dictation', { type: 'dictationKeyDown' }],
  ['view.tasks', { type: 'openTasks' }],
  ['dashboard.toggle', { type: 'toggleAgentDashboard' }],
  ['tab.previousRecent', { type: 'switchRecentTab' }]
] as const satisfies readonly (readonly [KeybindingActionId, WindowShortcutAction])[]

export function matchesRecentTabSwitcherChord(
  input: WindowShortcutInput,
  platform: NodeJS.Platform,
  keybindings?: KeybindingOverrides,
  options: KeybindingMatchOptions = {}
): boolean {
  const control = Boolean(input.control ?? input.ctrlKey)
  const meta = Boolean(input.meta ?? input.metaKey)
  const alt = Boolean(input.alt ?? input.altKey)
  if (input.code !== 'Tab' || !control || meta || alt) {
    return false
  }
  // Shift reverses the held Ctrl+Tab interaction; gate the family on its unshifted binding.
  return keybindingMatchesAction(
    'tab.previousRecent',
    {
      key: input.key,
      code: input.code,
      alt,
      meta,
      control,
      shift: false,
      altKey: alt,
      metaKey: meta,
      ctrlKey: control,
      shiftKey: false
    },
    platform,
    keybindings,
    options
  )
}

function isControlKey(input: WindowShortcutInput): boolean {
  return (
    input.code === 'ControlLeft' ||
    input.code === 'ControlRight' ||
    input.code === 'Control' ||
    input.key === 'Control'
  )
}

function isTabKey(input: WindowShortcutInput): boolean {
  return input.code === 'Tab' || input.key === 'Tab'
}

export function isRecentTabSwitcherCommitRelease(input: WindowShortcutInput): boolean {
  if (input.type !== 'keyUp' && input.type !== 'keyup') {
    return false
  }
  if (isControlKey(input)) {
    return true
  }
  const control = input.control ?? input.ctrlKey
  // Some Electron surfaces release Tab after Control is already up; commit rather than strand the switcher.
  return isTabKey(input) && control === false
}

export function resolveWindowShortcutAction(
  input: WindowShortcutInput,
  platform: NodeJS.Platform,
  keybindings?: KeybindingOverrides,
  options: KeybindingMatchOptions = {}
): WindowShortcutAction | null {
  for (const [binding, action] of WINDOW_SHORTCUT_ACTIONS) {
    if (keybindingMatchesAction(binding, input, platform, keybindings, options)) {
      return { ...action }
    }
  }

  // Ranges have separate conflict scopes and may share a chord; workspace-first preserves deterministic historical precedence.
  const worktreeIndex = matchKeybindingDigitIndex(
    'workspace.selectByIndex',
    input,
    platform,
    keybindings,
    options
  )
  if (worktreeIndex !== null) {
    return { type: 'jumpToWorktreeIndex', index: worktreeIndex }
  }

  const tabIndex = matchKeybindingDigitIndex(
    'tab.selectByIndex',
    input,
    platform,
    keybindings,
    options
  )
  if (tabIndex !== null) {
    return { type: 'jumpToTabIndex', index: tabIndex }
  }

  if (keybindingMatchesAction('tab.openQuickCommandsMenu', input, platform, keybindings, options)) {
    return { type: 'toggleQuickCommandsMenu' }
  }

  // Only explicitly allowlisted actions may intercept; leave readline/terminal chords such as Ctrl+R/U/E to the renderer/PTTY.
  return null
}

/** Whether the platform's native zoom chord for `direction` (Ctrl/Cmd+=/-/numpad) matches the user's zoom keybindings. */
export function nativeZoomCommandMatchesKeybindings(
  direction: 'in' | 'out',
  platform: NodeJS.Platform,
  keybindings?: KeybindingOverrides,
  options: KeybindingMatchOptions = {}
): boolean {
  const primary =
    platform === 'darwin' ? { meta: true, control: false } : { meta: false, control: true }
  const actionId = direction === 'in' ? 'zoom.in' : 'zoom.out'
  const candidates =
    direction === 'in'
      ? [
          { key: '=', code: 'Equal', shift: false },
          { key: '+', code: 'Equal', shift: true },
          { key: 'Add', code: 'NumpadAdd', shift: false }
        ]
      : [
          { key: '-', code: 'Minus', shift: false },
          { key: 'Subtract', code: 'NumpadSubtract', shift: false }
        ]

  return candidates.some((candidate) =>
    keybindingMatchesAction(
      actionId,
      { ...primary, alt: false, ...candidate },
      platform,
      keybindings,
      options
    )
  )
}
