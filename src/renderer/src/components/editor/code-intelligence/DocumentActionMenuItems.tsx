import {
  formatKeybinding,
  formatKeybindingList
} from '../../../../../shared/keybindings/formatting'
import { getShortcutPlatform } from '@/lib/keyboard/shortcut-platform'
import { useTranslate } from '@/i18n/use-translate'
import { Check } from 'lucide-react'
import { cn } from '@/lib/class-names'
import { ShortcutKeyCombo } from '@/components/ui/ShortcutKeyCombo'
import { editorCommandPaletteKey } from '../codemirror/editor-command-catalog'
import { columnSelectionShortcut } from '../codemirror/editor-column-selection'
import {
  currentWorkspaceEditHistoryScope,
  runWorkspaceEditHistoryAction,
  useWorkspaceEditHistoryActions
} from './workspace-edit-history-actions'
import {
  useCodeIntelligenceStore,
  type CodeContextMenuRequest
} from '@/store/code-intelligence/use-code-intelligence-store'
import type {
  EditorDocumentAction,
  EditorQuickFixRequest
} from '@/store/code-intelligence/code-intelligence-types'

export function DocumentActionMenuItems({
  menu,
  onClose
}: {
  menu: CodeContextMenuRequest
  onClose: () => void
}) {
  const t = useTranslate()
  const edit = menu.navigation?.editDocument
  const selection = menu.navigation?.syntaxSelection
  const column = menu.navigation?.columnSelection
  const workspace = menu.navigation?.workspace
  const scope = workspace
    ? currentWorkspaceEditHistoryScope(
        workspace.worktreeId,
        workspace.root,
        workspace.target.kind === 'environment' ? workspace.target.environmentId : null
      )
    : null
  const { hasUndo, hasRedo } = useWorkspaceEditHistoryActions(scope)
  const isMac = getShortcutPlatform() === 'darwin'
  function menuItem(
    title: string,
    activate: () => void,
    shortcut?: string,
    disabled?: boolean,
    checked?: boolean
  ) {
    return (
      <button
        type="button"
        role={checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
        aria-checked={checked}
        disabled={disabled ?? menu.readOnly}
        onClick={() => {
          onClose()
          activate()
        }}
        className="flex w-full items-center justify-between gap-4 rounded px-2 py-1 text-xs hover:bg-accent hover:text-accent-foreground disabled:opacity-45"
      >
        {checked === undefined ? (
          title
        ) : (
          <span className="flex items-center gap-2">
            <Check aria-hidden="true" className={cn('size-3', !checked && 'invisible')} />
            {title}
          </span>
        )}
        {shortcut && (
          <span className="font-mono text-3xs text-muted-foreground">
            {formatKeybindingList([shortcut], getShortcutPlatform())}
          </span>
        )}
      </button>
    )
  }
  function item(action: EditorDocumentAction, title: string, shortcut?: string) {
    return menuItem(title, () => edit?.(action), shortcut)
  }
  function actionListItem(
    loadRequest: () => EditorQuickFixRequest | undefined,
    title: string,
    shortcut: string
  ) {
    return menuItem(
      title,
      () => {
        const request = loadRequest()
        if (request) {
          useCodeIntelligenceStore.setState({ quickFixRequest: request })
        }
      },
      shortcut
    )
  }
  return (
    <>
      {menu.openCommands && (
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            onClose()
            menu.openCommands?.()
          }}
          className="flex w-full items-center justify-between gap-4 rounded px-2 py-1 text-xs hover:bg-accent hover:text-accent-foreground"
        >
          {t('ideCommands.title', 'Editor Commands')}
          <ShortcutKeyCombo
            size="compact"
            keys={formatKeybinding(
              editorCommandPaletteKey.replaceAll('-', '+'),
              getShortcutPlatform()
            )}
          />
        </button>
      )}
      {menu.navigation?.safeDelete &&
        menuItem(t('ideSymbolDelete.command', 'Safe Delete Symbol…'), menu.navigation.safeDelete)}
      {scope &&
        hasUndo &&
        menuItem(
          t('ideFix.undoLast', 'Undo Last Workspace Edit'),
          () => runWorkspaceEditHistoryAction(scope, 'undo'),
          undefined,
          false
        )}
      {scope &&
        hasRedo &&
        menuItem(
          t('ideFix.redoLast', 'Redo Workspace Edit'),
          () => runWorkspaceEditHistoryAction(scope, 'redo'),
          undefined,
          false
        )}
      {menu.navigation?.recentLocations && (
        <>
          {menuItem(
            t('ideRecentLocations.title', 'Recent Locations'),
            menu.navigation.recentLocations.show,
            'Mod+Shift+F12',
            false
          )}
          {menuItem(
            t('ideRecentLocations.lastEdit', 'Last Edit Location'),
            menu.navigation.recentLocations.lastEdit,
            undefined,
            false
          )}
        </>
      )}
      {column &&
        menuItem(
          t('ideColumnSelection.mode', 'Column Selection Mode'),
          column.toggle,
          columnSelectionShortcut(getShortcutPlatform()),
          false,
          column.active
        )}
      {selection && (
        <>
          {menuItem(
            t('ideSelection.expand', 'Expand Selection'),
            selection.expand,
            isMac ? 'Alt+ArrowUp' : 'Alt+Shift+ArrowRight',
            false
          )}
          {menuItem(
            t('ideSelection.shrink', 'Shrink Selection'),
            () => selection.shrink?.(),
            isMac ? 'Alt+ArrowDown' : 'Alt+Shift+ArrowLeft',
            !selection.shrink
          )}
        </>
      )}
      {menu.navigation?.testCounterparts &&
        menuItem(
          t('ideTestNav.action', 'Go to Test or Source'),
          menu.navigation.testCounterparts,
          'Alt+Shift+F12',
          false
        )}
      {menu.navigation?.hierarchy &&
        (['call', 'type'] as const).map((mode) => (
          <button
            key={mode}
            type="button"
            role="menuitem"
            className="flex w-full items-center gap-2 rounded px-2 py-1 text-xs hover:bg-accent hover:text-accent-foreground"
            onClick={() => {
              const request = menu.navigation?.hierarchy?.(mode, menu.line, menu.column)
              onClose()
              if (request) {
                useCodeIntelligenceStore.setState({ hierarchyRequest: request })
              }
            }}
          >
            {mode === 'call'
              ? t('ideCalls.title', 'Call Hierarchy')
              : t('ideTypes.title', 'Type Hierarchy')}
            <span className="ml-auto font-mono text-[10px] text-muted-foreground">
              {formatKeybindingList(
                [mode === 'call' ? 'Alt+Shift+H' : 'Alt+Shift+T'],
                getShortcutPlatform()
              )}
            </span>
          </button>
        ))}
      {edit && (
        <>
          {item(
            'formatDocument',
            t('ideDocument.format', 'Format Document'),
            menu.hasSelection ? undefined : 'Alt+Shift+F'
          )}
          {menu.hasSelection &&
            item('formatSelection', t('ideDocument.selection', 'Format Selection'), 'Alt+Shift+F')}
          {item('organizeImports', t('ideDocument.imports', 'Organize Imports'), 'Alt+Shift+O')}
        </>
      )}
      {menu.navigation?.showSourceCodeEdit && (
        <>
          {menuItem(
            t('ideSurroundCode.title', 'Surround With…'),
            () => menu.navigation?.showSourceCodeEdit?.('surround'),
            getShortcutPlatform() === 'linux' ? 'Alt+Shift+Z' : 'Mod+Alt+T'
          )}
          {menuItem(
            t('ideUnwrapCode.title', 'Unwrap…'),
            () => menu.navigation?.showSourceCodeEdit?.('unwrap'),
            'Mod+Shift+Delete'
          )}
        </>
      )}
      {menu.navigation?.refactor &&
        actionListItem(
          menu.navigation.refactor,
          t('ideRefactor.title', 'Refactor…'),
          getShortcutPlatform() === 'darwin' ? 'Ctrl+T' : 'Ctrl+Alt+Shift+T'
        )}
      {menu.navigation?.changeSignature &&
        menuItem(
          t('ideChangeSignature.title', 'Change Signature…'),
          () => {
            const request = menu.navigation?.changeSignature?.()
            if (request) {
              useCodeIntelligenceStore.setState({ changeSignatureRequest: request })
            }
          },
          'Mod+F6'
        )}
      {menu.navigation?.quickFixes &&
        actionListItem(
          () => menu.navigation?.quickFixes?.(menu.line, menu.column),
          t('ideFix.title', 'Quick Fix'),
          'Mod+.'
        )}
      {menu.bookmarks && (
        <>
          {menuItem(
            menu.bookmarks.exists
              ? t('editorBookmarks.removeCurrent', 'Remove Bookmark')
              : t('editorBookmarks.addCurrent', 'Add Bookmark'),
            menu.bookmarks.toggle,
            'Mod+F2',
            false
          )}
          {menuItem(
            t('editorBookmarks.browse', 'Show Bookmarks…'),
            menu.bookmarks.show,
            'Mod+Shift+F2',
            false
          )}
        </>
      )}
    </>
  )
}
