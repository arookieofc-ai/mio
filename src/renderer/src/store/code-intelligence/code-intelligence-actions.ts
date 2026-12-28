import { openEditorFilesOnHost } from '@/lib/editor/file-operations/editor-language-host'
import { useAppStore } from '@/store/index'
import { invokeNative, isTauriNativeHost } from '@/web/tauri-native-host'
import type { EditorCommandRequest } from './editor-command-request'
import type { SymbolDeleteRequest } from './symbol-delete-request'
import { normalizeDebugPathKey } from '../debug/debug-session-paths'
import type {
  CodeDiagnostic,
  EditorNavigationSource,
  EditorDefinitionPreviewScope,
  EditorDocumentationRequest,
  EditorSourceCodeEditRequest,
  EditorHierarchyRequest,
  EditorQuickFixRequest,
  EditorChangeSignatureRequest,
  EditorFileHistoryRequest,
  EditorTestCreationRequest,
  RecentCodeLocationRequest,
  EditorRenameTarget,
  SourcePosition,
  CodeGotoKind,
  CodeLocation,
  CodeNavigationResult,
  CodeOutlineResult,
  CodePrepareRename,
  CodeWorkspaceEdit,
  LspRuntimeStatusEvent,
  LspServerStatus
} from './code-intelligence-types'
import { applyWorkspaceEditInMio, replaceWholeWordInString } from './code-workspace-edit'
import { configuredLanguageServerId } from './language-server-selection'

export type CodeChooserState = {
  viewId?: string
  title: string
  symbol: string
  items: CodeLocation[]
  source: 'lsp' | 'fallback' | 'index'
  openLocation?: (location: CodeLocation) => void
  definitionPreview?: {
    id: number
    scope: EditorDefinitionPreviewScope
    loading: boolean
    incomplete?: boolean
    unavailable?: boolean
  }
  anchor: { x: number; y: number }
}

export type CodeOutlineState = {
  viewId?: string
  workspace?: SourcePosition['workspace']
  filePath: string
  language: string
  symbols: CodeOutlineResult['symbols']
  source: CodeOutlineResult['source']
}

export type CodeRenameRequest = {
  worktreeId?: string
  viewId?: string
  target?: EditorRenameTarget
  filePath: string
  workspaceRoot: string | null
  language: string
  text: string
  line: number
  column: number
  currentName: string
  lspAvailable: boolean
  anchor: { x: number; y: number }
}

export type CodeStatusHint = {
  viewId?: string
  text: string
  tone: 'info' | 'warning'
  language?: string
}

export type CodeContextMenuRequest = {
  openCommands?: () => void
  navigation?: EditorNavigationSource
  bookmarks?: { exists: boolean; toggle: () => void; show: () => void }
  filePath: string
  workspaceRoot: string | null
  language: string
  text: string
  line: number
  column: number
  word: string
  readOnly: boolean
  hasSelection: boolean
  x: number
  y: number
}

export type CodeNavActionParams = {
  navigation?: EditorNavigationSource
  filePath: string
  workspaceRoot: string | null
  language: string
  text: string
  line: number
  column: number
  word: string
  anchor: { x: number; y: number }
}

export type CodeIntelligenceState = {
  diagnosticsByFile: Record<string, CodeDiagnostic[]>
  runtimeStatusByServer: Record<string, LspRuntimeStatusEvent>
  serverStatuses: LspServerStatus[]
  installingServerId: string | null
  canGoBack: boolean
  canGoForward: boolean
  chooser: CodeChooserState | null
  documentationRequest: EditorDocumentationRequest | null
  sourceCodeEditRequest: EditorSourceCodeEditRequest | null
  editorCommandRequest: EditorCommandRequest | null
  symbolDeleteRequest: SymbolDeleteRequest | null
  outline: CodeOutlineState | null
  renameRequest: CodeRenameRequest | null
  hierarchyRequest: EditorHierarchyRequest | null
  quickFixRequest: EditorQuickFixRequest | null
  changeSignatureRequest: EditorChangeSignatureRequest | null
  fileHistoryRequest: EditorFileHistoryRequest | null
  testCreationRequest: EditorTestCreationRequest | null
  recentLocationRequest: RecentCodeLocationRequest | null
  contextMenu: CodeContextMenuRequest | null
  statusHint: CodeStatusHint | null

  recordCursorPlace: (
    filePath: string,
    line: number,
    column: number,
    workspace?: SourcePosition['workspace']
  ) => void
  jumpToLocation: (target: SourcePosition, origin?: SourcePosition & { column: number }) => void
  navigateBack: () => boolean
  navigateForward: () => boolean
  closeChooser: () => void
  closeDocumentation: (request: EditorDocumentationRequest) => void
  closeOutline: () => void
  closeRename: () => void
  openContextMenu: (req: CodeContextMenuRequest) => void
  closeContextMenu: () => void
  showStatusHint: (hint: CodeStatusHint) => void
  dismissStatusHint: () => void
  previewDefinition: (params: CodeNavActionParams) => Promise<void>
  runGoto: (params: CodeNavActionParams & { kind: CodeGotoKind }) => Promise<void>
  runFindReferences: (params: CodeNavActionParams) => Promise<void>
  openOutline: (params: {
    navigation?: EditorNavigationSource
    filePath: string
    workspaceRoot: string | null
    language: string
    text: string
  }) => Promise<void>
  beginRename: (params: CodeNavActionParams) => Promise<void>
  commitRename: (newName: string) => Promise<void>
  refreshServerStatuses: (workspaceRoot?: string | null) => Promise<void>
  installServer: (serverId: string, workspaceRoot?: string | null) => Promise<void>
}

export function dedupeCodeLocations(locations: readonly CodeLocation[]): CodeLocation[] {
  const seen = new Set<string>()
  const out: CodeLocation[] = []
  for (const loc of locations) {
    const key = `${normalizeDebugPathKey(loc.filePath)}:${loc.line}:${loc.column}`
    if (!seen.has(key)) {
      seen.add(key)
      out.push(loc)
    }
  }
  return out
}

export function isSelfDeclarationTarget(
  target: CodeLocation,
  filePath: string,
  line: number,
  column: number
): boolean {
  if (normalizeDebugPathKey(target.filePath) !== normalizeDebugPathKey(filePath)) {
    return false
  }
  return (
    line >= target.line &&
    line <= target.endLine &&
    column >= target.column &&
    column <= target.endColumn
  )
}

export async function executeCodeNavigation(
  params: CodeNavActionParams,
  action: CodeGotoKind | 'references'
): Promise<CodeNavigationResult | null> {
  if (params.navigation) {
    const result = await params.navigation.lookup(action, params.line, params.column)
    if (result !== 'legacy') {
      return result
    }
    if (!params.navigation.local) {
      return null
    }
  }
  if (!isTauriNativeHost()) {
    return null
  }
  const result = await invokeNative<CodeNavigationResult>(
    action === 'references' ? 'mio_lsp_references' : 'mio_lsp_definition',
    {
      filePath: params.filePath,
      workspaceRoot: params.workspaceRoot,
      language: params.language,
      serverId: configuredLanguageServerId(params.language, params.filePath),
      line: params.line,
      column: params.column,
      text: params.text,
      ...(action === 'references' ? { includeDeclaration: true } : { kind: action })
    }
  )
  return result
}

export async function executeLspPrepareRename(
  params: CodeNavActionParams
): Promise<CodePrepareRename | null> {
  if (!isTauriNativeHost()) {
    return null
  }
  return invokeNative<CodePrepareRename | null>('mio_lsp_prepare_rename', {
    filePath: params.filePath,
    workspaceRoot: params.workspaceRoot,
    language: params.language,
    serverId: configuredLanguageServerId(params.language, params.filePath),
    line: params.line,
    column: params.column,
    text: params.text
  })
}

export async function executeCodeRenameCommit(
  req: CodeRenameRequest,
  trimmedName: string,
  readLiveBuffer: (key: string) => string | null
): Promise<string | null> {
  if (req.lspAvailable && isTauriNativeHost()) {
    const edit = await invokeNative<CodeWorkspaceEdit | null>('mio_lsp_rename', {
      filePath: req.filePath,
      workspaceRoot: req.workspaceRoot,
      language: req.language,
      serverId: configuredLanguageServerId(req.language, req.filePath),
      line: req.line,
      column: req.column,
      newName: trimmedName,
      text: req.text
    })
    if (!edit?.files.length) {
      throw new Error('No symbol edits were found.')
    }
    const stats = await applyWorkspaceEditInMio(edit, req, readLiveBuffer)
    return `Renamed '${req.currentName}' -> '${trimmedName}' (${stats.editsApplied} edits across ${stats.filesUpdated} files)`
  }
  const key = normalizeDebugPathKey(req.filePath)
  const appState = useAppStore.getState()
  const openTab = openEditorFilesOnHost({ kind: 'local' }, req.workspaceRoot, req.worktreeId).find(
    (f) =>
      !f.readOnly &&
      !f.externalMutation &&
      !f.pendingOwnerMigration &&
      !f.csvPreviewOnly &&
      normalizeDebugPathKey(f.filePath) === key
  )
  if (!openTab) {
    return null
  }
  const currentText = readLiveBuffer(openTab.id) ?? appState.editorDrafts[openTab.id] ?? req.text
  const { text, count } = replaceWholeWordInString(currentText, req.currentName, trimmedName)
  if (count > 0 && text !== currentText) {
    appState.setEditorDraft(openTab.id, text)
    appState.markFileDirty(openTab.id, true)
    return `Renamed '${req.currentName}' -> '${trimmedName}' (${count} occurrences in file)`
  }
  return null
}
