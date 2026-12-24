import { useAppStore } from '@/store'
import {
  captureWorkspaceSelection,
  isWorkspaceSelected
} from '@/lib/workspace/ownership/active-workspace-host'
import { columnSelectionActions } from './editor-column-selection'
import { requestEditorDocumentation } from './editor-documentation-surface'
import { openSourceCodeEdit } from './source-code-edit-launch'
import { sourceSyntaxLanguage } from './source-syntax-inspection'
import { editorHierarchy } from './openidea-symbol-hierarchy'
import { runEditorDocumentAction } from './openidea-document-actions'
import { loadEditorQuickFixes } from './openidea-quick-fixes'
import { loadChangeSignature } from './openidea-change-signature'
import { prepareSymbolDeleteRequest } from './openidea-symbol-delete'
import { useCodeIntelligenceStore } from '@/store/code-intelligence/use-code-intelligence-store'
import { prepareFileHistoryRequest } from './openidea-file-history'
import { syntaxSelectionActions } from './syntax-selection-extension'
import { recentCodeLocationActions } from './recent-code-location-extension'
import { testCounterpartAction } from './openidea-test-navigation'
import { prepareEditorRename } from './openidea-rename'
import { Facet, type Text } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { relativePathInsideRoot } from '../../../../../shared/file-access/cross-platform-path'
import { openIdeaLibraryPath } from '../../../../../shared/editor/openidea-library-path'
import { getRuntimeEnvironmentRevision } from '@/runtime/rpc/environment-revisions/runtime-environment-revision'
import {
  editorSourceWorkspace,
  isCurrentEditorSourceWorkspace
} from '@/lib/editor/file-operations/editor-source-location'
import { resolveEditorHost } from '@/lib/editor/file-operations/editor-language-host'
import type { OpenIdeaOutlineItem } from '../../../../../shared/rpc-contract/editor/openidea-document'
import type {
  CodeDocumentSymbol,
  EditorNavigationSource
} from '@/store/code-intelligence/code-intelligence-types'
import type { OpenIdeaEditorDocument } from './openidea-editor-document'
import type { CodeIntelBundleContext } from './codemirror-code-intel-bundle'
import { localSourceIndex, localOutline } from './local-source-index'
import { localDefinition } from './open-file-symbols'

function toDocumentSymbol(item: OpenIdeaOutlineItem): CodeDocumentSymbol {
  return {
    name: item.name,
    detail: item.detail,
    kind: item.kind,
    line: item.range.start.line + 1,
    column: item.range.start.col + 1,
    endLine: item.range.end.line + 1,
    endColumn: item.range.end.col + 1,
    selectionLine: item.selection_range.start.line + 1,
    selectionColumn: item.selection_range.start.col + 1,
    children: item.children.map(toDocumentSymbol)
  }
}

function documentPosition(doc: Text, offset: number) {
  const line = doc.lineAt(offset)
  return { line: line.number - 1, col: offset - line.from }
}

export const navigationDocument = Facet.define<{
  document: OpenIdeaEditorDocument
  context: () => CodeIntelBundleContext
}>()
export function captureEditorNavigation(view: EditorView): EditorNavigationSource | undefined {
  const binding = view.state.facet(navigationDocument)[0]
  if (!binding) {
    return
  }
  const context = binding.context()
  const workspace = editorSourceWorkspace(context)
  const { doc, selection } = view.state
  const workspaceSelection = captureWorkspaceSelection(useAppStore.getState())
  const pairingRevision =
    workspace?.target.kind === 'environment'
      ? getRuntimeEnvironmentRevision(workspace.target.environmentId)
      : undefined
  const target = workspace?.target ?? resolveEditorHost(context)
  const isOwner = () => {
    const current = binding.context()
    return (
      view.dom.isConnected &&
      current.filePath === context.filePath &&
      current.viewId === context.viewId &&
      isWorkspaceSelected(useAppStore.getState(), workspaceSelection) &&
      (workspace
        ? Boolean(isCurrentEditorSourceWorkspace(workspace, pairingRevision))
        : resolveEditorHost(current)?.kind === 'local')
    )
  }
  const isCurrent = () => view.state.doc === doc && isOwner()
  const navigation: EditorNavigationSource = {
    workspace,
    viewId: context.viewId,
    isOwner,
    showDocumentation:
      workspace || target?.kind === 'local'
        ? (position, preferCompletion) =>
            requestEditorDocumentation(
              view,
              binding.document,
              context,
              isCurrent,
              position,
              navigation,
              preferCompletion
            )
        : undefined,
    definitionPreview: workspace
      ? { workspace, pairingRevision, isCurrent, restoreFocus: () => view.focus() }
      : undefined,
    syntaxSelection: syntaxSelectionActions(view),
    columnSelection: columnSelectionActions(view),
    recentLocations: recentCodeLocationActions(view),
    testCounterparts: testCounterpartAction(
      view,
      binding.document,
      workspace,
      context.filePath,
      context.viewId
    ),
    hierarchy: workspace
      ? (mode, line, column) =>
          editorHierarchy(
            mode,
            binding.document,
            doc,
            context.viewId,
            workspace,
            context.filePath,
            line,
            column
          )
      : undefined,
    showSourceCodeEdit:
      !context.readOnly && !view.state.readOnly && sourceSyntaxLanguage(view.state)
        ? (mode) => openSourceCodeEdit(view, context.viewId, isCurrent, mode)
        : undefined,
    editDocument:
      workspace && !context.readOnly
        ? (action) => runEditorDocumentAction(binding.document, view, doc, action)
        : undefined,
    quickFixes:
      workspace && !context.readOnly
        ? (line, column) => ({
            viewId: context.viewId,
            load: () =>
              loadEditorQuickFixes(
                binding.document,
                doc,
                { line: line - 1, col: column - 1 },
                workspace
              )
          })
        : undefined,
    refactor:
      workspace && !context.readOnly && selection.ranges.length === 1
        ? () => {
            const start = documentPosition(doc, selection.main.from)
            const end = documentPosition(doc, selection.main.to)
            return {
              viewId: context.viewId,
              scope: 'refactor',
              load: () => loadEditorQuickFixes(binding.document, doc, { start, end }, workspace)
            }
          }
        : undefined,
    safeDelete:
      workspace &&
      !context.readOnly &&
      !view.state.readOnly &&
      selection.ranges.length === 1 &&
      sourceSyntaxLanguage(view.state)
        ? () => {
            if (isCurrent()) {
              useCodeIntelligenceStore.setState({
                symbolDeleteRequest: prepareSymbolDeleteRequest(
                  view,
                  binding.document,
                  workspace,
                  context.filePath,
                  context.viewId,
                  isOwner,
                  () => binding.context().readOnly
                )
              })
            }
          }
        : undefined,
    changeSignature:
      workspace && !context.readOnly && context.language === 'java'
        ? () => ({
            viewId: context.viewId,
            load: () =>
              loadChangeSignature(
                binding.document,
                doc,
                documentPosition(doc, selection.main.head),
                workspace
              )
          })
        : undefined,
    fileHistory: workspace
      ? () => prepareFileHistoryRequest(binding.document, view, doc, context)
      : undefined,
    local: target?.kind === 'local',
    rename: (line, column) =>
      prepareEditorRename(binding.document, doc, { line: line - 1, col: column - 1 }, workspace),
    async outline() {
      const local = () => {
        const roots = isCurrent() && localSourceIndex(view.state)?.roots
        return roots && roots.length
          ? { source: 'fallback' as const, symbols: localOutline(doc, roots) }
          : null
      }
      if (!binding.document.automatic) {
        const result = local()
        if (result) {
          return result
        }
      }
      const items = await binding.document.outline(doc).catch(() => null)
      if (!items || items === 'legacy') {
        return local() ?? items
      }
      if (!items.length) {
        return local() ?? { source: 'openidea', symbols: [] }
      }
      return { source: 'openidea', symbols: items.map(toDocumentSymbol) }
    },
    async lookup(action, line, column) {
      const fallback = () =>
        action === 'definition' && isCurrent()
          ? localDefinition(context, view.state, line, column)
          : null
      if (!binding.document.automatic) {
        const location = fallback()
        if (location) {
          return location
        }
      }
      const environmentId =
        workspace?.target.kind === 'environment' ? workspace.target.environmentId : undefined
      const pairingRevision = environmentId
        ? getRuntimeEnvironmentRevision(environmentId)
        : undefined
      const reply = await binding.document.locations(doc, action, {
        line: line - 1,
        col: column - 1
      })
      if (!reply || reply === 'legacy') {
        return fallback() ?? reply
      }
      if (
        !workspace ||
        (environmentId && getRuntimeEnvironmentRevision(environmentId) !== pairingRevision)
      ) {
        return null
      }
      const locations = reply.items.flatMap(({ path, range, uri, library }) => {
        const libraryPath =
          library && (!environmentId || pairingRevision !== undefined)
            ? openIdeaLibraryPath(library.handle, library.title, pairingRevision)
            : null
        if (!libraryPath && (uri || !relativePathInsideRoot(workspace.root, path))) {
          return []
        }
        return [
          {
            filePath: libraryPath ?? path,
            workspace,
            line: range.start.line + 1,
            column: range.start.col + 1,
            endLine: range.end.line + 1,
            endColumn: range.end.col + 1,
            preview: null,
            symbolName: null
          }
        ]
      })
      if (!locations.length) {
        const location = fallback()
        if (location) {
          return location
        }
      }
      return {
        source: 'lsp',
        serverId: null,
        locations,
        incomplete: reply.incomplete || locations.length < reply.items.length
      }
    }
  }
  return navigation
}
