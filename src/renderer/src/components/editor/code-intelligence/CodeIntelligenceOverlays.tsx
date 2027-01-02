import { SymbolHierarchyDialog } from './SymbolHierarchyDialog'
import { ChangeSignatureDialog } from './ChangeSignatureDialog'
import { FileHistoryDialog } from './FileHistoryDialog'
import { TestCreationDialog } from './TestCreationDialog'
import { RecentCodeLocationsDialog } from './RecentCodeLocationsDialog'
import { QuickFixDialog } from './QuickFixDialog'
import { AlertCircle, Info, X } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { useCodeIntelligenceStore } from '@/store/code-intelligence/use-code-intelligence-store'
import { cn } from '@/lib/class-names'
import type { BreakpointPopoverRequest } from '../codemirror/breakpoint-gutter'
import type { DebugValueInspectRequest } from '../codemirror/debug-inline-values'
import { DebugBreakpointPopover } from '../debug/DebugBreakpointPopover'
import { DebugValueInspectPopover } from '../debug/DebugValueInspectPopover'
import { CodeEditorContextMenu } from './CodeEditorContextMenu'
import { EditorCommandPalette } from './EditorCommandPalette'
import { SymbolDeleteDialog } from './SymbolDeleteDialog'
import { CodeNavigationChooserPopover } from './CodeNavigationChooserPopover'
import { EditorDocumentationPopover } from './EditorDocumentationPopover'
import { SourceCodeEditPopover } from './SourceCodeEditPopover'
import { CodeOutlinePopover } from './CodeOutlinePopover'
import { CodeRenamePopover } from './CodeRenamePopover'

export function CodeIntelligenceOverlays(props: {
  filePath: string
  viewId: string
  workspaceRoot: string | null
  bpPopover: BreakpointPopoverRequest | null
  valueInspect: (DebugValueInspectRequest & { filePath: string }) | null
  onCloseBpPopover: () => void
  onCloseValueInspect: () => void
  onRunContextCommand: (command: 'cut' | 'copy' | 'paste' | 'select-all') => void
}): React.JSX.Element {
  const { filePath, viewId } = props
  const t = useTranslate()
  const chooser = useCodeIntelligenceStore((s) => s.chooser)
  const documentation = useCodeIntelligenceStore((s) => s.documentationRequest)
  const sourceCodeEdit = useCodeIntelligenceStore((s) => s.sourceCodeEditRequest)
  const outline = useCodeIntelligenceStore((s) => s.outline)
  const hierarchy = useCodeIntelligenceStore((s) => s.hierarchyRequest)
  const fileHistory = useCodeIntelligenceStore((s) => s.fileHistoryRequest)
  const testCreation = useCodeIntelligenceStore((s) => s.testCreationRequest)
  const recentLocations = useCodeIntelligenceStore((s) => s.recentLocationRequest)
  const changeSignature = useCodeIntelligenceStore((s) => s.changeSignatureRequest)
  const quickFix = useCodeIntelligenceStore((s) => s.quickFixRequest)
  const renameRequest = useCodeIntelligenceStore((s) => s.renameRequest)
  const editorCommands = useCodeIntelligenceStore((s) => s.editorCommandRequest)
  const symbolDelete = useCodeIntelligenceStore((s) => s.symbolDeleteRequest)
  const contextMenu = useCodeIntelligenceStore((s) => s.contextMenu)
  const statusHint = useCodeIntelligenceStore((s) => s.statusHint)
  const closeChooser = useCodeIntelligenceStore((s) => s.closeChooser)
  const closeOutline = useCodeIntelligenceStore((s) => s.closeOutline)
  const closeRename = useCodeIntelligenceStore((s) => s.closeRename)
  const closeContextMenu = useCodeIntelligenceStore((s) => s.closeContextMenu)
  const dismissStatusHint = useCodeIntelligenceStore((s) => s.dismissStatusHint)
  const activeBpPopover = props.bpPopover?.filePath === filePath ? props.bpPopover : null
  const activeValueInspect = props.valueInspect?.filePath === filePath ? props.valueInspect : null

  return (
    <>
      {editorCommands?.viewId === viewId && <EditorCommandPalette request={editorCommands} />}
      {symbolDelete?.viewId === viewId && <SymbolDeleteDialog request={symbolDelete} />}
      {hierarchy?.viewId === viewId && (
        <SymbolHierarchyDialog key={hierarchy.mode} request={hierarchy} />
      )}
      {changeSignature?.viewId === viewId && <ChangeSignatureDialog request={changeSignature} />}
      {fileHistory?.viewId === viewId && <FileHistoryDialog request={fileHistory} />}
      {recentLocations?.viewId === viewId && (
        <RecentCodeLocationsDialog request={recentLocations} />
      )}
      {testCreation?.viewId === viewId && (
        <TestCreationDialog key={testCreation.proposal.fingerprint} request={testCreation} />
      )}
      {quickFix && quickFix.viewId === viewId && <QuickFixDialog request={quickFix} />}
      {chooser && (!chooser.viewId || chooser.viewId === viewId) ? (
        <CodeNavigationChooserPopover
          key={chooser.definitionPreview?.id}
          chooser={chooser}
          workspaceRoot={props.workspaceRoot}
          onClose={closeChooser}
        />
      ) : null}
      {sourceCodeEdit?.viewId === viewId && (
        <SourceCodeEditPopover key={sourceCodeEdit.id} request={sourceCodeEdit} />
      )}
      {documentation?.viewId === viewId && (
        <EditorDocumentationPopover key={documentation.id} request={documentation} />
      )}
      {outline &&
      outline.filePath === filePath &&
      (!outline.viewId || outline.viewId === viewId) ? (
        <CodeOutlinePopover outline={outline} onClose={closeOutline} />
      ) : null}
      {renameRequest &&
      renameRequest.filePath === filePath &&
      (!renameRequest.viewId || renameRequest.viewId === viewId) ? (
        <CodeRenamePopover
          key={`${renameRequest.filePath}:${renameRequest.line}:${renameRequest.column}`}
          request={renameRequest}
          onClose={closeRename}
        />
      ) : null}
      {contextMenu &&
      contextMenu.filePath === filePath &&
      (!contextMenu.navigation || contextMenu.navigation.viewId === viewId) ? (
        <CodeEditorContextMenu
          menu={contextMenu}
          onRunCommand={props.onRunContextCommand}
          onClose={closeContextMenu}
        />
      ) : null}
      {activeBpPopover ? (
        <DebugBreakpointPopover
          key={`${activeBpPopover.filePath}:${activeBpPopover.line}`}
          filePath={activeBpPopover.filePath}
          fileKey={activeBpPopover.fileKey}
          line={activeBpPopover.line}
          x={activeBpPopover.x}
          y={activeBpPopover.y}
          focusLog={activeBpPopover.focusLog}
          onClose={props.onCloseBpPopover}
        />
      ) : null}
      {activeValueInspect ? (
        <DebugValueInspectPopover
          expression={activeValueInspect.expression}
          variable={activeValueInspect.variable}
          x={activeValueInspect.x}
          y={activeValueInspect.y}
          onClose={props.onCloseValueInspect}
        />
      ) : null}
      {statusHint && (!statusHint.viewId || statusHint.viewId === viewId) ? (
        <div
          role="status"
          className={cn(
            'fixed right-6 bottom-12 z-40 flex max-w-md items-center gap-2 rounded-md border px-3 py-1.5 text-xs shadow-lg',
            statusHint.tone === 'warning'
              ? 'border-status-warning-border bg-status-warning-background text-status-warning-foreground'
              : 'border-border bg-popover text-popover-foreground'
          )}
        >
          {statusHint.tone === 'warning' ? (
            <AlertCircle className="size-3.5 shrink-0 text-status-warning" />
          ) : (
            <Info className="size-3.5 shrink-0 text-primary" />
          )}
          <span className="truncate">{statusHint.text}</span>
          <button
            type="button"
            onClick={dismissStatusHint}
            aria-label={t('auto.components.editor.codeIntelligence.dismissHint', 'Dismiss hint')}
            className="rounded p-0.5 text-muted-foreground hover:text-foreground"
          >
            <X className="size-3" />
          </button>
        </div>
      ) : null}
    </>
  )
}
