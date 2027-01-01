import { useEffect, useRef, useState } from 'react'
import { positionEditorContextMenu } from '../dom-context-menu-boundary'
import {
  BookOpenText,
  Braces,
  Copy,
  FileSearch,
  History,
  PanelTop,
  ListTree,
  Navigation,
  Pencil,
  Scissors,
  ClipboardPaste,
  type LucideIcon
} from 'lucide-react'
import { ShortcutKeyCombo } from '@/components/ui/ShortcutKeyCombo'
import { getShortcutPlatform } from '@/lib/keyboard/shortcut-platform'
import { formatKeybindingList } from '../../../../../shared/keybindings/formatting'
import { DocumentActionMenuItems } from './DocumentActionMenuItems'
import { editorAgentCommands } from '../agent/editor-agent-actions'
import { useTranslate } from '@/i18n/use-translate'
import {
  useCodeIntelligenceStore,
  type CodeContextMenuRequest
} from '@/store/code-intelligence/use-code-intelligence-store'

const MENU_ITEM_CLASS =
  'flex w-full items-center justify-between gap-4 rounded px-2 py-1 text-xs hover:bg-accent hover:text-accent-foreground'
const MENU_ITEM_WITH_DISABLED_STYLE = `${MENU_ITEM_CLASS} disabled:opacity-45`
const SHORTCUT_CLASS = 'font-mono text-[10px] text-muted-foreground'

const MENU_SHORTCUTS = {
  definition: 'Mod+B',
  typeDefinition: 'Mod+Shift+B',
  implementation: 'Mod+Alt+B',
  references: 'Shift+F12',
  rename: 'F2',
  outline: 'Mod+F12',
  cut: 'Mod+X',
  copy: 'Mod+C',
  paste: 'Mod+V',
  selectAll: 'Mod+A'
} as const

function shortcutText(binding: string): string {
  return formatKeybindingList([binding], getShortcutPlatform())
}

export function CodeEditorContextMenu({
  menu,
  onRunCommand,
  onClose
}: {
  menu: CodeContextMenuRequest
  onRunCommand: (command: 'cut' | 'copy' | 'paste' | 'select-all') => void
  onClose: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const panelRef = useRef<HTMLDivElement | null>(null)
  const [coords, setCoords] = useState({ x: menu.x, y: menu.y })
  const previewDefinition = useCodeIntelligenceStore((s) => s.previewDefinition)
  const runGoto = useCodeIntelligenceStore((s) => s.runGoto)
  const runFindReferences = useCodeIntelligenceStore((s) => s.runFindReferences)
  const openOutline = useCodeIntelligenceStore((s) => s.openOutline)
  const beginRename = useCodeIntelligenceStore((s) => s.beginRename)

  useEffect(() => {
    positionEditorContextMenu({ x: menu.x, y: menu.y }, panelRef.current, setCoords)
  }, [menu.x, menu.y])

  useEffect(() => {
    const onPointerDown = (e: PointerEvent): void => {
      if (e.target instanceof Node && !panelRef.current?.contains(e.target)) {
        onClose()
      }
    }
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
      }
    }
    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('blur', onClose)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('blur', onClose)
    }
  }, [onClose])

  const navPayload = {
    navigation: menu.navigation,
    filePath: menu.filePath,
    workspaceRoot: menu.workspaceRoot,
    language: menu.language,
    text: menu.text,
    line: menu.line,
    column: menu.column,
    word: menu.word,
    anchor: { x: menu.x, y: menu.y }
  }

  function commandItem(
    shortcut: keyof typeof MENU_SHORTCUTS | React.JSX.Element,
    Icon: LucideIcon | null,
    label: string,
    run: () => void,
    disabled?: boolean
  ): React.JSX.Element {
    return (
      <button
        type="button"
        role="menuitem"
        disabled={disabled}
        onClick={() => {
          onClose()
          run()
        }}
        className={disabled === undefined ? MENU_ITEM_CLASS : MENU_ITEM_WITH_DISABLED_STYLE}
      >
        {Icon ? (
          <span className="flex items-center gap-2">
            <Icon
              className={
                shortcut === 'definition'
                  ? 'size-3.5 text-primary'
                  : 'size-3.5 text-muted-foreground'
              }
            />
            {label}
          </span>
        ) : (
          <span className="pl-5">{label}</span>
        )}
        {typeof shortcut === 'string' ? (
          <span className={SHORTCUT_CLASS}>{shortcutText(MENU_SHORTCUTS[shortcut])}</span>
        ) : (
          shortcut
        )}
      </button>
    )
  }

  return (
    <div
      ref={panelRef}
      role="menu"
      data-code-context-menu="true"
      style={{ left: coords.x, top: coords.y }}
      className="scrollbar-sleek fixed z-50 max-h-[calc(100dvh-1rem)] min-w-56 overflow-y-auto rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-lg"
    >
      {menu.navigation &&
        editorAgentCommands(menu.navigation.viewId)
          .filter(
            (command) =>
              command.id === 'agent.choose' ||
              command.id === 'agent.inline' ||
              command.id === 'agent.add'
          )
          .map((command) => (
            <button
              type="button"
              role="menuitem"
              className={MENU_ITEM_CLASS}
              key={command.id}
              onClick={() => {
                onClose()
                command.run()
              }}
            >
              {command.label}
              {command.key && <span className={SHORTCUT_CLASS}>{command.key}</span>}
            </button>
          ))}
      {commandItem(
        'definition',
        Navigation,
        t('auto.components.editor.codeIntelligence.goToDefinition', 'Go to Definition'),
        () => void runGoto({ ...navPayload, kind: 'definition' })
      )}

      {menu.navigation?.showDocumentation &&
        commandItem(
          <ShortcutKeyCombo keys={['F1']} size="compact" />,
          BookOpenText,
          t('ideQuickDocumentation.title', 'Quick Documentation'),
          () => menu.navigation?.showDocumentation?.({ line: menu.line, column: menu.column })
        )}

      {menu.navigation?.definitionPreview &&
        commandItem(
          <ShortcutKeyCombo
            keys={getShortcutPlatform() === 'darwin' ? ['⌥', 'Space'] : ['Alt', 'F12']}
            size="compact"
          />,
          PanelTop,
          t('ideDefinitionPreview.title', 'Quick Definition'),
          () => void previewDefinition(navPayload)
        )}

      {commandItem(
        'typeDefinition',
        Braces,
        t('auto.components.editor.codeIntelligence.goToTypeDefinition', 'Go to Type Definition'),
        () => void runGoto({ ...navPayload, kind: 'typeDefinition' })
      )}

      {commandItem(
        'implementation',
        Braces,
        t('auto.components.editor.codeIntelligence.goToImplementation', 'Go to Implementation'),
        () => void runGoto({ ...navPayload, kind: 'implementation' })
      )}

      {commandItem(
        'references',
        FileSearch,
        t('auto.components.editor.codeIntelligence.findReferences', 'Find References'),
        () => void runFindReferences(navPayload)
      )}

      {menu.navigation?.fileHistory && (
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            const request = menu.navigation?.fileHistory?.()
            onClose()
            if (request) {
              useCodeIntelligenceStore.setState({ fileHistoryRequest: request })
            }
          }}
          className={MENU_ITEM_CLASS}
        >
          <span className="flex items-center gap-2">
            <History className="size-3.5 text-muted-foreground" />
            {t('ideFileHistory.title', 'Local History…')}
          </span>
        </button>
      )}

      <DocumentActionMenuItems menu={menu} onClose={onClose} />
      {commandItem(
        'rename',
        Pencil,
        t('auto.components.editor.codeIntelligence.renameSymbol', 'Rename Symbol'),
        () => void beginRename(navPayload),
        menu.readOnly
      )}

      {commandItem(
        'outline',
        ListTree,
        t('auto.components.editor.codeIntelligence.fileStructure', 'File Structure'),
        () =>
          void openOutline({
            navigation: menu.navigation,
            filePath: menu.filePath,
            workspaceRoot: menu.workspaceRoot,
            language: menu.language,
            text: menu.text
          })
      )}

      <div className="my-1 border-t border-border/70" />

      {commandItem(
        'cut',
        Scissors,
        t('auto.components.editor.codeIntelligence.cut', 'Cut'),
        () => onRunCommand('cut'),
        menu.readOnly || !menu.hasSelection
      )}

      {commandItem(
        'copy',
        Copy,
        t('auto.components.editor.codeIntelligence.copy', 'Copy'),
        () => onRunCommand('copy'),
        !menu.hasSelection
      )}

      {commandItem(
        'paste',
        ClipboardPaste,
        t('auto.components.editor.codeIntelligence.paste', 'Paste'),
        () => onRunCommand('paste'),
        menu.readOnly
      )}

      {commandItem(
        'selectAll',
        null,
        t('auto.components.editor.codeIntelligence.selectAll', 'Select All'),
        () => onRunCommand('select-all')
      )}
    </div>
  )
}
