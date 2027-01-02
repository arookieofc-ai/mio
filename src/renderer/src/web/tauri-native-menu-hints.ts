// Why: Electron rebuilds its application menu on every keybinding and locale
// update so labels and shortcut hints track the live registry; the Tauri menu
// is built once, so the renderer pushes each change back through
// `mio_menu_set_hints`. `baseText` is the i18n-aware label, `hint` is the
// rendered chord list or null to clear.
import { getEffectiveKeybindingsForAction } from '../../../shared/keybindings/effective'
import { formatKeybindingList } from '../../../shared/keybindings/formatting'
import type { KeybindingActionId } from '../../../shared/keybindings/types'
import { i18n, translate } from '../i18n/i18n'
import { getBrowserPlatform } from './preload-api/web-storage'
import { invokeNative, isTauriNativeHost } from './tauri-native-host'
import { rebuildTauriSystemTray } from './tauri-native-tray-api'

export type TauriMenuItemUpdate = {
  id: string
  /** i18n-aware label sent as `baseText`; Rust renders it verbatim with hint. */
  baseText: string
  /** Rendered chord hint; null clears any previously pushed hint. */
  hint: string | null
}

export type TauriMenuHintBinding = {
  id: string
  actionId: KeybindingActionId
  /** English fallback matching application_menu_spec's display label. */
  baseText: string
  /** Renderer i18n key (`menu.*`) used when a non-English locale is active. */
  i18nKey?: string
}

// Menu items whose hint text follows a rebindable action, keyed by their
// application_menu_spec id so the Rust command can find them by `menu.get`.
export const TAURI_MENU_HINT_BINDINGS: readonly TauriMenuHintBinding[] = [
  { id: 'file-settings', actionId: 'app.settings', baseText: 'Settings', i18nKey: 'menu.settings' },
  {
    id: 'view-force-reload',
    actionId: 'app.forceReload',
    baseText: 'Force Reload',
    i18nKey: 'menu.forceReload'
  },
  { id: 'view-zoom-in', actionId: 'zoom.in', baseText: 'Zoom In', i18nKey: 'menu.zoomIn' },
  { id: 'view-zoom-out', actionId: 'zoom.out', baseText: 'Zoom Out', i18nKey: 'menu.zoomOut' },
  {
    id: 'view-zoom-reset',
    actionId: 'zoom.reset',
    baseText: 'Reset Size',
    i18nKey: 'menu.resetSize'
  },
  {
    id: 'view-toggle-left-sidebar',
    actionId: 'sidebar.left.toggle',
    baseText: 'Toggle Left Sidebar',
    i18nKey: 'menu.toggleLeftSidebar'
  },
  {
    id: 'view-toggle-right-sidebar',
    actionId: 'sidebar.right.toggle',
    baseText: 'Toggle Right Sidebar',
    i18nKey: 'menu.toggleRightSidebar'
  },
  {
    id: 'view-toggle-worktree-palette',
    actionId: 'worktree.palette',
    baseText: 'Open Worktree Palette',
    i18nKey: 'menu.openWorktreePalette'
  }
]

// Menu items that are not rebindable but still need a locale-aware label.
// `hint: null` keeps the spec's static label when no translation applies.
const TAURI_MENU_LABEL_BINDINGS: readonly {
  id: string
  i18nKey: string
  baseText: string
  nonMacOnly?: boolean
}[] = [
  { id: 'menu-section-file', i18nKey: 'menu.file', baseText: 'File', nonMacOnly: true },
  { id: 'menu-section-edit', i18nKey: 'menu.edit', baseText: 'Edit' },
  { id: 'menu-section-view', i18nKey: 'menu.view', baseText: 'View' },
  { id: 'menu-section-window', i18nKey: 'menu.window', baseText: 'Window' },
  { id: 'menu-section-help', i18nKey: 'menu.help', baseText: 'Help' },
  { id: 'menu-section-appearance', i18nKey: 'menu.appearance', baseText: 'Appearance' },
  { id: 'file-quit', i18nKey: 'menu.exit', baseText: 'Exit' },
  {
    id: 'help-check-for-updates',
    i18nKey: 'menu.checkForUpdates',
    baseText: 'Check for Updates...'
  },
  { id: 'help-crash-report', i18nKey: 'menu.reportCrash', baseText: 'Report Crash...' },
  { id: 'help-feature-tour', i18nKey: 'menu.exploreMio', baseText: 'Explore Mio' },
  {
    id: 'help-setup-guide',
    i18nKey: 'menu.gettingStarted',
    baseText: 'Getting Started with Mio'
  },
  { id: 'edit-copy', i18nKey: 'menu.copy', baseText: 'Copy', nonMacOnly: true },
  { id: 'edit-paste', i18nKey: 'menu.paste', baseText: 'Paste' },
  { id: 'edit-select-all', i18nKey: 'menu.selectAll', baseText: 'Select All' },
  { id: 'view-reload', i18nKey: 'menu.reload', baseText: 'Reload' },
  { id: 'view-toggle-status-bar', i18nKey: 'menu.showStatusBar', baseText: 'Show Status Bar' },
  {
    id: 'view-appearance-tasks',
    i18nKey: 'menu.showTasksButton',
    baseText: 'Show Tasks Button'
  },
  {
    id: 'view-appearance-automations',
    i18nKey: 'menu.showAutomationsButton',
    baseText: 'Show Automations Button'
  },
  {
    id: 'view-appearance-mobile',
    i18nKey: 'menu.showMobileButton',
    baseText: 'Show Mio Mobile Button'
  },
  {
    id: 'view-appearance-titlebar',
    i18nKey: 'menu.showTitlebarAppName',
    baseText: 'Show Titlebar App Name'
  }
]

export function computeTauriMenuUpdates(
  platform: NodeJS.Platform,
  overrides?: Parameters<typeof getEffectiveKeybindingsForAction>[2]
): TauriMenuItemUpdate[] {
  const updates: TauriMenuItemUpdate[] = []
  for (const { id, actionId, baseText, i18nKey } of TAURI_MENU_HINT_BINDINGS) {
    let bindings: string[] = []
    try {
      bindings = getEffectiveKeybindingsForAction(actionId, platform, overrides)
    } catch {
      bindings = []
    }
    updates.push({
      id,
      baseText: i18nKey ? translate(i18nKey, baseText) : baseText,
      hint: bindings.length ? formatKeybindingList(bindings, platform) : null
    })
  }
  for (const { id, i18nKey, baseText, nonMacOnly } of TAURI_MENU_LABEL_BINDINGS) {
    if (nonMacOnly && platform === 'darwin') {
      continue
    }
    const fallback = id === 'file-quit' && platform !== 'win32' ? 'Quit' : baseText
    updates.push({ id, baseText: translate(i18nKey, fallback), hint: null })
  }
  return updates
}

export async function syncTauriMenuHints(
  overrides?: Parameters<typeof getEffectiveKeybindingsForAction>[2]
): Promise<void> {
  if (!isTauriNativeHost()) {
    return
  }
  const updates = computeTauriMenuUpdates(getBrowserPlatform(), overrides)
  await invokeNative('mio_menu_set_hints', { args: { updates } }).catch(() => {})
}

let menuHintsSyncInstalled = false

export function installTauriMenuHintsSync(): () => void {
  if (!isTauriNativeHost() || menuHintsSyncInstalled) {
    return () => {}
  }
  menuHintsSyncInstalled = true
  let latestOverrides: Parameters<typeof getEffectiveKeybindingsForAction>[2]
  const push = (): void => {
    void syncTauriMenuHints(latestOverrides)
  }
  const unsubKeybindings =
    window.api?.keybindings?.onChanged((snapshot) => {
      latestOverrides = snapshot.overrides
      push()
    }) ?? (() => {})
  const onLanguageChanged = (): void => {
    push()
    void rebuildTauriSystemTray()
  }
  i18n.on('languageChanged', onLanguageChanged)
  void window.api?.keybindings
    ?.get()
    .then((snapshot) => {
      latestOverrides = snapshot.overrides
      push()
    })
    .catch(() => {
      push()
    })
  return () => {
    menuHintsSyncInstalled = false
    unsubKeybindings()
    i18n.off('languageChanged', onLanguageChanged)
  }
}
