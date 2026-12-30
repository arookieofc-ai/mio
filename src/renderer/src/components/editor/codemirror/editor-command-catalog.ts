import {
  deleteLine,
  moveLineDown,
  moveLineUp,
  toggleComment,
  toggleBlockComment
} from '@codemirror/commands'
import { foldCode, unfoldCode } from '@codemirror/language'
import { openSearchPanel, gotoLine } from '@codemirror/search'
import type { Command, EditorView, KeyBinding } from '@codemirror/view'
import { translate } from '@/i18n/i18n'
import { editorAgentCommands } from '../agent/editor-agent-actions'
import type { EditorCommandEntry } from '@/store/code-intelligence/editor-command-request'
import type { EditorNavigationSource } from '@/store/code-intelligence/code-intelligence-types'
import { duplicateLineOrSelection, joinEditorLines, splitEditorLine } from './editor-line-commands'
import { toggleEditorCase } from './editor-toggle-case'
import { triggerCodeAction, type CodeNavigationContext } from './code-navigation-actions'

const commandBindings = [
  { key: 'Mod-Shift-d', run: duplicateLineOrSelection },
  { key: 'Mod-Alt-j', run: joinEditorLines },
  { key: 'Mod-Enter', run: splitEditorLine },
  { key: 'Mod-Alt-u', run: toggleEditorCase }
] satisfies KeyBinding[]

export const editorEditingCommandKeymap: KeyBinding[] = commandBindings.map(({ key, run }) => ({
  key,
  run: (view) => {
    if (view.composing || view.state.readOnly) {
      return false
    }
    return run(view)
  }
}))

export const editorCommandPaletteKey = 'Mod-Shift-p'

export function editorCommandEntries(
  view: EditorView,
  context: CodeNavigationContext,
  navigation: EditorNavigationSource
): EditorCommandEntry[] {
  const entries: EditorCommandEntry[] = editorAgentCommands(navigation.viewId)
  const writable = !view.state.readOnly && !context.readOnly
  function add(
    id: string,
    label: string,
    run: () => boolean | void,
    key?: string,
    edit = false
  ): void {
    entries.push({ id, label, key, run, edit })
  }
  function edit(id: string, label: string, run: Command): void {
    add(
      id,
      label,
      () => run(view),
      commandBindings.find((binding) => binding.run === run)?.key,
      true
    )
  }

  if (writable) {
    edit(
      'duplicate',
      translate('ideCommands.duplicate', 'Duplicate Line or Selection'),
      duplicateLineOrSelection
    )
    edit('join', translate('ideCommands.join', 'Join Lines'), joinEditorLines)
    edit('split', translate('ideCommands.split', 'Split Line'), splitEditorLine)
    edit('case', translate('ideCommands.toggleCase', 'Toggle Case'), toggleEditorCase)
    edit('moveUp', translate('ideCommands.moveUp', 'Move Lines Up'), moveLineUp)
    edit('moveDown', translate('ideCommands.moveDown', 'Move Lines Down'), moveLineDown)
    edit('delete', translate('ideCommands.deleteLine', 'Delete Lines'), deleteLine)
    if (view.state.languageDataAt('commentTokens', view.state.selection.main.head).length) {
      edit('comment', translate('ideCommands.comment', 'Toggle Comment'), toggleComment)
    }
    if (
      view.state
        .languageDataAt<{ block?: unknown }>('commentTokens', view.state.selection.main.head)
        .some(({ block }) => block)
    ) {
      edit(
        'blockComment',
        translate('ideCommands.blockComment', 'Toggle Block Comment'),
        toggleBlockComment
      )
    }
    if (navigation.safeDelete) {
      add(
        'safeDelete',
        translate('ideSymbolDelete.command', 'Safe Delete Symbol…'),
        navigation.safeDelete,
        undefined,
        true
      )
    }
    const editDocument = navigation.editDocument
    if (editDocument) {
      const selected = !view.state.selection.main.empty
      edit(
        'format',
        selected
          ? translate('ideDocument.selection', 'Format Selection')
          : translate('ideDocument.format', 'Format Document'),
        () => {
          editDocument(selected ? 'formatSelection' : 'formatDocument')
          return true
        }
      )
      edit('imports', translate('ideDocument.imports', 'Organize Imports'), () => {
        editDocument('organizeImports')
        return true
      })
    }
  }

  add('find', translate('ideCommands.find', 'Find in File'), () => openSearchPanel(view), 'Mod-f')
  add('line', translate('ideCommands.goToLine', 'Go to Line'), () => gotoLine(view))
  add(
    'definition',
    translate('auto.components.editor.codeIntelligence.goToDefinition', 'Go to Definition'),
    () => triggerCodeAction(view, context, 'definition'),
    'Mod-b'
  )
  add(
    'references',
    translate('auto.components.editor.codeIntelligence.findReferences', 'Find References'),
    () => triggerCodeAction(view, context, 'references'),
    'Shift-F12'
  )
  add(
    'outline',
    translate('auto.components.editor.codeIntelligence.fileStructure', 'File Structure'),
    () => triggerCodeAction(view, context, 'outline'),
    'Mod-F12'
  )
  add('fold', translate('ideCommands.fold', 'Fold Code'), () => foldCode(view))
  add('unfold', translate('ideCommands.unfold', 'Unfold Code'), () => unfoldCode(view))

  const column = navigation.columnSelection
  if (column) {
    add(
      'column',
      column.active
        ? translate('ideCommands.exitColumn', 'Exit Column Selection Mode')
        : translate('ideColumnSelection.mode', 'Column Selection Mode'),
      column.toggle
    )
  }
  const locations = navigation.recentLocations
  if (locations) {
    add(
      'recentLocations',
      translate('ideRecentLocations.title', 'Recent Locations'),
      locations.show,
      'Mod-Shift-F12'
    )
  }
  return entries
}
