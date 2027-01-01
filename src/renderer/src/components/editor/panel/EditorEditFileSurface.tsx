import { useContext } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { EditorCommandOwnerContext } from '../commands/editor-command-owner-context'
import type { OpenFile } from '@/store/slices/editor/types/open-file'
import type { PendingEditorReveal } from '@/store/slices/editor/types/pending-editor-reveal'
import { matchesPendingEditorReveal } from '@/lib/editor/editor-view-reveal-match'
import type { GitDiffResult } from '../../../../../shared/git/diff/git-diff-compare-types'
import type { GitStatusEntry } from '../../../../../shared/git/status/git-status-types'
import { ChangesModeView } from './ChangesModeView'
import { ConflictBanner, ConflictPlaceholderView } from '../conflict-review/ConflictComponents'
import {
  CsvViewer,
  CsvPagedViewer,
  ImageViewer,
  IpynbViewer,
  MermaidViewer,
  MonacoEditor,
  MediaViewer
} from '../editor-lazy-views'
import type { EditorConflictNavigation } from '../conflict-review/useEditorConflictNavigation'
import { EditorFileLoadErrorView } from '../loading/EditorFileLoadErrorView'
import { RecoverableRenderErrorBoundary } from '../../error-boundaries/RecoverableRenderErrorBoundary'
import {
  HOST_STARTED,
  USER_RETRY,
  type FileContent,
  type ReloadContentOptions
} from '../loading/editor-panel-content-types'
import { CustomEditorExternalChangeBanner } from '../external-changes/CustomEditorExternalChangeBanner'
import { PluginFileTypeSuggestion } from '../plugin-editors/PluginFileTypeSuggestion'
import { BinaryFileDefaultAppButton } from '../document-media/BinaryFileDefaultAppButton'
import { EditorMarkdownFileSurface, type MarkdownEditProps } from './EditorMarkdownFileSurface'
import type { ActivePluginCustomEditor } from '@/store/plugins/file-editors/plugin-custom-editors'
import { PluginEditorSourceFallbackNotice } from '../plugin-editors/PluginEditorNeedsDesktopNotice'
import PluginCustomEditorFrame from '../plugin-editors/PluginCustomEditorFrame'
import PluginBytesCustomEditorSurface from '../plugin-editors/PluginBytesCustomEditorSurface'
import { ExternalFileChangeBanner } from '../external-changes/ExternalFileChangeBanner'
import { isEditorWritableView } from '../save/queue/editor-save-writer-view'

// Retry is a user act: it may start a stopped WSL distro.

const noopEditorContentChange = (_content: string): void => {}
const noopEditorSave = async (_content: string): Promise<boolean> => false

export function EditorEditFileSurface(
  props: MarkdownEditProps & {
    diffViewStateKey: string
    pdfViewStateKey: string
    pdfPreferenceKey: string
    fileContent: FileContent | undefined
    diffContent: GitDiffResult | undefined
    editBuffer: string | undefined
    activeConflictEntry: GitStatusEntry | null
    monacoLanguage: string
    isMarkdown: boolean
    isMermaid: boolean
    isSvg?: boolean
    isCsv: boolean
    isNotebook: boolean
    customEditor?: ActivePluginCustomEditor | null
    isChangesMode: boolean
    sideBySide: boolean
    pendingEditorReveal: PendingEditorReveal | null
    getConflictNavigation: (
      file: OpenFile,
      content: string,
      viewStateId: string
    ) => EditorConflictNavigation | undefined
    handleSave: (content: string) => Promise<boolean>
    reloadContent: (file: OpenFile, options?: ReloadContentOptions) => void
  }
): React.JSX.Element {
  const {
    activeFile,
    viewStateScopeId,
    editorViewStateKey,
    pdfPreferenceKey,
    fileContent,
    editBuffer,
    monacoLanguage,
    isMarkdown,
    isMermaid,
    isSvg = false,
    isCsv,
    isNotebook,
    customEditor,
    mdViewMode,
    markdownAnnotationsEnabled,
    markdownDocuments,
    getConflictNavigation,
    handleContentChange,
    handleDirtyStateHint,
    handleSave,
    reloadContent
  } = props
  const t = useTranslate()
  const isCommandOwner = useContext(EditorCommandOwnerContext)
  if (activeFile.conflict?.kind === 'conflict-placeholder') {
    return <ConflictPlaceholderView file={activeFile} />
  }
  if (!fileContent) {
    return (
      <div className="flex items-center justify-center h-full text-muted-foreground text-sm">
        {t('auto.components.editor.EditorContent.b2735221f5', 'Loading...')}
      </div>
    )
  }
  if (fileContent.csvPreview) {
    return (
      <CsvPagedViewer
        key={activeFile.id}
        file={fileContent.csvPreview}
        preferenceKey={pdfPreferenceKey}
        filePath={activeFile.filePath}
        onReload={() => reloadContent(activeFile)}
      />
    )
  }
  if (fileContent.loadError) {
    return (
      <EditorFileLoadErrorView
        message={fileContent.loadError}
        code={fileContent.loadErrorCode}
        worktreeId={activeFile.worktreeId}
        onRetry={() => reloadContent(activeFile, USER_RETRY)}
        onHostStarted={() => reloadContent(activeFile, HOST_STARTED)}
      />
    )
  }
  if (customEditor?.contentKind === 'bytes') {
    return (
      <PluginBytesCustomEditorSurface
        key={`${activeFile.id}\u0000${customEditor.key}`}
        editor={customEditor}
        file={activeFile}
        fileContent={fileContent}
        onSave={handleSave}
        reloadContent={reloadContent}
      />
    )
  }
  if (fileContent.isBinary) {
    if (fileContent.mediaUrl && !fileContent.isImage) {
      return (
        <MediaViewer
          key={fileContent.mediaUrl}
          src={fileContent.mediaUrl}
          mimeType={fileContent.mimeType ?? 'video/mp4'}
          filePath={activeFile.filePath}
          playbackCacheKey={props.pdfViewStateKey}
          source={fileContent.byteSource}
        />
      )
    }
    if (fileContent.isImage) {
      return (
        <div className="flex h-full min-h-0 flex-col">
          {activeFile.externalMutation === 'changed' ? (
            <ExternalFileChangeBanner
              file={activeFile}
              currentContent=""
              reloadContent={reloadContent}
              binary
            />
          ) : null}
          <div className="min-h-0 flex-1">
            <ImageViewer
              content={fileContent.content}
              src={fileContent.mediaUrl}
              byteSize={fileContent.size}
              filePath={activeFile.filePath}
              mimeType={fileContent.mimeType}
              preferenceKey={pdfPreferenceKey}
              scrollCacheKey={props.pdfViewStateKey}
              focusPane={{ file: activeFile, viewStateId: viewStateScopeId }}
              editFileId={isEditorWritableView(activeFile) ? activeFile.id : null}
            />
          </div>
        </div>
      )
    }
    return (
      <div className="flex h-full flex-col">
        <PluginEditorSourceFallbackNotice fileId={activeFile.id} filePath={activeFile.filePath} />
        <PluginFileTypeSuggestion filePath={activeFile.filePath} />
        <div className="flex flex-1 flex-col items-center justify-center gap-3 text-sm text-muted-foreground">
          {t('auto.components.editor.EditorContent.b9de81ba52', 'Binary file — cannot display')}
          {fileContent.byteSource && (
            <BinaryFileDefaultAppButton key={activeFile.id} source={fileContent.byteSource} />
          )}
        </div>
      </div>
    )
  }

  const currentContent = editBuffer ?? fileContent.content
  const externalChangeBanner =
    activeFile.externalMutation === 'changed' ? (
      <CustomEditorExternalChangeBanner
        file={activeFile}
        currentContent={currentContent}
        reloadContent={reloadContent}
      />
    ) : null

  if (props.isChangesMode) {
    const changesView = (
      <ChangesModeView
        activeFile={activeFile}
        dc={props.diffContent}
        modifiedContent={currentContent}
        activeConflictEntry={props.activeConflictEntry}
        resolvedLanguage={monacoLanguage}
        sideBySide={props.sideBySide}
        viewStateScopeId={viewStateScopeId}
        diffViewStateKey={props.diffViewStateKey}
        onContentChange={handleContentChange}
        onSave={isMarkdown ? markdownDocuments.mdSave : handleSave}
      />
    )
    if (!externalChangeBanner) {
      return changesView
    }
    // ChangesModeView sizes itself with flex-1, which a block parent ignores.
    return (
      <div className="flex flex-1 min-h-0 flex-col">
        {externalChangeBanner}
        <div className="flex min-h-0 flex-1 flex-col">{changesView}</div>
      </div>
    )
  }

  const reveal = matchesPendingEditorReveal(props.pendingEditorReveal, activeFile, viewStateScopeId)
    ? props.pendingEditorReveal
    : null
  // Remount per pane/path so cleanup snapshots scroll instead of reusing an instance across files.
  const monacoRemountKey = `${viewStateScopeId}\u0000${activeFile.filePath}`
  const monacoEditor = (
    // Contain Monaco initialization errors to this pane; retry remounts the editor.
    <RecoverableRenderErrorBoundary
      boundaryId="editor.monaco"
      surface="code-editor"
      resetKey={monacoRemountKey}
    >
      <MonacoEditor
        key={monacoRemountKey}
        fileId={activeFile.id}
        filePath={activeFile.filePath}
        noteSource={activeFile}
        viewStateKey={editorViewStateKey}
        viewStateId={viewStateScopeId}
        relativePath={activeFile.relativePath}
        content={currentContent}
        language={monacoLanguage}
        readOnly={activeFile.readOnly === true}
        liveTail={activeFile.liveTail === true}
        onContentChange={
          activeFile.readOnly === true ? noopEditorContentChange : handleContentChange
        }
        onSave={
          activeFile.readOnly === true
            ? noopEditorSave
            : isMarkdown
              ? markdownDocuments.mdSave
              : handleSave
        }
        worktreeId={activeFile.worktreeId}
        markdownAnnotationsEnabled={markdownAnnotationsEnabled && isMarkdown}
        conflictDecorationsEnabled={activeFile.conflict?.conflictStatus === 'unresolved'}
        revealLine={reveal?.line}
        revealColumn={reveal?.column}
        revealMatchLength={reveal?.matchLength}
        revealRangeEnd={reveal?.rangeEnd}
        revealLfPosition={reveal?.lfPosition}
        markdownDocuments={isMarkdown ? markdownDocuments.markdownDocuments : undefined}
      />
    </RecoverableRenderErrorBoundary>
  )

  const editorSurface = customEditor ? (
    <PluginCustomEditorFrame
      key={`${activeFile.id}\u0000${customEditor.key}`}
      editor={customEditor}
      fileId={activeFile.id}
      content={currentContent}
      readOnly={activeFile.readOnly === true}
      onContentChange={handleContentChange}
      onSave={handleSave}
      onDirtyHint={handleDirtyStateHint}
    />
  ) : isMarkdown ? (
    <EditorMarkdownFileSurface
      activeFile={activeFile}
      viewStateScopeId={viewStateScopeId}
      editorViewStateKey={editorViewStateKey}
      currentContent={currentContent}
      mdViewMode={mdViewMode}
      inlineMarkdownRenderState={props.inlineMarkdownRenderState}
      showMarkdownTableOfContents={props.showMarkdownTableOfContents}
      showMarkdownFrontmatter={props.showMarkdownFrontmatter}
      onCloseMarkdownTableOfContents={props.onCloseMarkdownTableOfContents}
      markdownAnnotationsEnabled={markdownAnnotationsEnabled}
      markdownDocuments={markdownDocuments}
      getMarkdownSourceLineOffset={props.getMarkdownSourceLineOffset}
      handleContentChange={handleContentChange}
      handleDirtyStateHint={handleDirtyStateHint}
      monacoEditor={monacoEditor}
    />
  ) : isSvg && mdViewMode === 'rich' ? (
    <ImageViewer
      key={activeFile.id}
      svgSource={currentContent}
      filePath={activeFile.filePath}
      mimeType="image/svg+xml"
    />
  ) : isMermaid && mdViewMode === 'rich' ? (
    <MermaidViewer
      key={activeFile.id}
      content={currentContent}
      scrollCacheKey={`${editorViewStateKey}:mermaid-diagram`}
    />
  ) : isCsv && mdViewMode === 'rich' ? (
    <CsvViewer
      key={activeFile.id}
      content={currentContent}
      filePath={activeFile.filePath}
      worktreeId={activeFile.worktreeId}
      runtimeEnvironmentId={activeFile.runtimeEnvironmentId}
      preferenceKey={pdfPreferenceKey}
      fileId={activeFile.id}
      isDirty={activeFile.isDirty}
      onDirtyStateHint={activeFile.readOnly ? undefined : handleDirtyStateHint}
      onContentChange={activeFile.readOnly ? undefined : handleContentChange}
      onSave={activeFile.readOnly ? undefined : handleSave}
    />
  ) : isNotebook && mdViewMode === 'rich' ? (
    <IpynbViewer
      key={`${viewStateScopeId}\u0000${activeFile.id}`}
      content={currentContent}
      fileId={activeFile.id}
      filePath={activeFile.filePath}
      worktreeId={activeFile.worktreeId}
      viewStateId={viewStateScopeId}
      scrollCacheKey={`${editorViewStateKey}:notebook`}
      reveal={reveal}
      canAutoFocus={isCommandOwner}
      onContentChange={handleContentChange}
      onDirtyStateHint={handleDirtyStateHint}
      onSave={handleSave}
    />
  ) : (
    monacoEditor
  )

  return (
    <div className="flex flex-1 min-h-0 flex-col">
      {externalChangeBanner}
      {customEditor ? null : (
        <PluginEditorSourceFallbackNotice fileId={activeFile.id} filePath={activeFile.filePath} />
      )}
      {customEditor ? null : (
        <PluginFileTypeSuggestion
          filePath={activeFile.filePath}
          purpose={monacoLanguage === 'plaintext' ? 'open' : 'editor'}
        />
      )}
      {activeFile.conflict && (
        <ConflictBanner
          file={activeFile}
          entry={props.activeConflictEntry}
          conflictNavigation={getConflictNavigation(activeFile, currentContent, viewStateScopeId)}
        />
      )}
      <div className="min-h-0 flex-1 relative">{editorSurface}</div>
    </div>
  )
}
