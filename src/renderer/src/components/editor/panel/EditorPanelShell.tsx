import { Suspense, type JSX, type Ref } from 'react'
import { useAppStore } from '@/store/index'
import { findFirstIndexedWorktree } from '@/lib/workspace/ownership/worktree-runtime-owner-index'
import type { OpenFile } from '@/store/slices/editor/types/open-file'
import { EditorContent } from '../EditorContent'
import { EditorPanelHeader, type EditorPanelHeaderControls } from './header/EditorPanelHeader'
import { UntitledFileRenameDialog } from './untitled-rename/UntitledFileRenameDialog'
import type { getEditorPanelRenderModel } from './editor-panel-render-model'
import type { DiffContent, FileContent } from '../loading/editor-panel-content-types'
import { shouldShowEditorPanelHeader } from './header/editor-header'
import { getUntitledFileRoot } from './untitled-rename/untitled-file-rename-path'
import { useTranslate } from '@/i18n/use-translate'
import { selectWorktreesByRepo } from '@/store/workspaces/catalog/workspace-record-fields'
import type { EditorReloadUi } from '../external-changes/reload-from-disk/editor-reload-from-disk-feedback'

type EditorPanelRenderModel = ReturnType<typeof getEditorPanelRenderModel>

type EditorPanelShellProps = EditorPanelHeaderControls & {
  panelRef: Ref<HTMLDivElement>
  activeViewStateId: string | null | undefined
  model: EditorPanelRenderModel
  openFiles: OpenFile[]
  fileContents: Record<string, FileContent>
  diffContents: Record<string, DiffContent>
  editorDrafts: Record<string, string>
  pendingEditorReveal: ReturnType<typeof useAppStore.getState>['pendingEditorReveal']
  renameDialogFile: OpenFile | null
  renameError: string | null
  disableRenameBrowse: boolean
  onContentChange: (content: string) => void
  onContentChangeForFile: (file: OpenFile, content: string) => void
  onDirtyStateHint: (dirty: boolean) => void
  onSave: (content: string) => Promise<boolean>
  onSaveForFile: (file: OpenFile, content: string) => Promise<boolean>
  onReloadContent: (file: OpenFile) => void
  onReloadFromDisk: (ui?: EditorReloadUi) => void
  onCloseMarkdownTableOfContents: () => void
  onCloseRenameDialog: () => void
  onRenameConfirm: (newRelPath: string) => Promise<void>
  markdownAnnotationsEnabled: boolean
}

export function EditorPanelShell(props: EditorPanelShellProps): JSX.Element {
  const { panelRef, activeFile, activeViewStateId, model } = props
  const { renameDialogFile, onCloseRenameDialog, onRenameConfirm } = props
  const viewStateId = activeViewStateId ?? activeFile.id
  return (
    <div ref={panelRef} className="flex flex-col flex-1 min-w-0 min-h-0">
      {shouldShowEditorPanelHeader(activeFile, model.isCombinedDiff) && (
        <EditorPanelHeader
          activeFile={activeFile}
          viewStateId={viewStateId}
          copiedPathVisible={props.copiedPathVisible}
          isSingleDiff={model.isSingleDiff}
          isDiffSurface={model.isDiffSurface}
          isMarkdown={model.isMarkdown}
          isCsv={model.isCsv}
          isNotebook={model.isNotebook}
          isSvg={model.isSvg}
          customEditorTitles={model.customEditorTitles}
          hasEditorToggle={model.hasEditorToggle}
          availableEditorToggleModes={model.availableEditorToggleModes}
          effectiveToggleValue={model.effectiveToggleValue}
          canOpenPreview={model.canOpenPreview}
          canShowMarkdownPreview={model.canShowMarkdownPreview}
          canShowMarkdownTableOfContents={model.canShowMarkdownTableOfContents}
          isMarkdownTableOfContentsDisabled={model.isMarkdownTableOfContentsDisabled}
          shouldShowMarkdownExportAction={model.shouldShowMarkdownExportAction}
          canExportMarkdownToPdf={model.canExportMarkdownToPdf}
          showMarkdownTableOfContents={props.showMarkdownTableOfContents}
          canShowMarkdownFrontmatterToggle={props.canShowMarkdownFrontmatterToggle}
          markdownFrontmatterVisible={props.markdownFrontmatterVisible}
          sideBySide={props.sideBySide}
          openFileState={model.openFileState}
          onCopyPath={props.onCopyPath}
          onOpenDiffTargetFile={props.onOpenDiffTargetFile}
          onOpenPreview={props.onOpenPreview}
          onOpenMarkdownPreview={props.onOpenMarkdownPreview}
          onToggleSideBySide={props.onToggleSideBySide}
          onEditorToggleChange={props.onEditorToggleChange}
          onToggleMarkdownTableOfContents={props.onToggleMarkdownTableOfContents}
          onToggleMarkdownFrontmatter={props.onToggleMarkdownFrontmatter}
          onExportMarkdownToPdf={props.onExportMarkdownToPdf}
          createArtifactRequest={props.createArtifactRequest}
          onReloadFromDisk={props.onReloadFromDisk}
        />
      )}
      <Suspense fallback={<EditorLoadingFallback />}>
        <EditorContent
          activeFile={activeFile}
          viewStateScopeId={viewStateId}
          fileContents={props.fileContents}
          diffContents={props.diffContents}
          editBuffers={props.editorDrafts}
          openFiles={props.openFiles}
          worktreeEntries={model.worktreeEntries}
          resolvedLanguage={model.resolvedLanguage}
          isMarkdown={model.isMarkdown}
          isMermaid={model.isMermaid}
          isSvg={model.isSvg}
          isCsv={model.isCsv}
          isNotebook={model.isNotebook}
          customEditor={model.activeCustomEditor}
          mdViewMode={model.mdViewMode}
          inlineMarkdownRenderState={model.inlineMarkdownRenderState}
          isChangesMode={model.isDiffSurface && !model.isSingleDiff}
          sideBySide={props.sideBySide}
          pendingEditorReveal={props.pendingEditorReveal}
          handleContentChange={props.onContentChange}
          handleContentChangeForFile={props.onContentChangeForFile}
          handleDirtyStateHint={props.onDirtyStateHint}
          handleSave={props.onSave}
          handleSaveForFile={props.onSaveForFile}
          reloadContent={props.onReloadContent}
          showMarkdownTableOfContents={props.showMarkdownTableOfContents}
          showMarkdownFrontmatter={props.markdownFrontmatterVisible}
          onCloseMarkdownTableOfContents={props.onCloseMarkdownTableOfContents}
          markdownAnnotationsEnabled={props.markdownAnnotationsEnabled}
        />
      </Suspense>
      <UntitledFileRenameDialog
        open={renameDialogFile !== null}
        currentName={renameDialogFile?.relativePath ?? ''}
        worktreePath={
          renameDialogFile
            ? getUntitledFileRoot(
                renameDialogFile,
                findFirstIndexedWorktree(
                  selectWorktreesByRepo(useAppStore.getState()),
                  renameDialogFile.worktreeId
                )?.path
              )
            : ''
        }
        disableBrowse={props.disableRenameBrowse}
        externalError={props.renameError}
        onClose={onCloseRenameDialog}
        onConfirm={onRenameConfirm}
      />
    </div>
  )
}

function EditorLoadingFallback(): JSX.Element {
  const t = useTranslate()
  return (
    <div className="flex items-center justify-center h-full text-muted-foreground text-sm">
      {t('auto.components.editor.EditorPanelShell.e2c4dec350', 'Loading editor...')}
    </div>
  )
}
