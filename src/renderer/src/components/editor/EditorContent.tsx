import { isCombinedDiffTab } from './loading/editor-panel-diff-reload'
import { GitGraphTab } from './git-graph/git-graph-tab'
import { useAppStore } from '@/store'
import type { ActivePluginCustomEditor } from '@/store/plugins/file-editors/plugin-custom-editors'
import type { MarkdownViewMode, OpenFile } from '@/store/slices/editor/types/open-file'
import type { PendingEditorReveal } from '@/store/slices/editor/types/pending-editor-reveal'
import type { GitDiffResult } from '../../../../shared/git/diff/git-diff-compare-types'
import type { GitStatusEntry } from '../../../../shared/git/status/git-status-types'
import { CheckRunDetailsPanel } from './check-details/panel/CheckRunDetailsPanel'
import { CombinedDiffViewer, MarkdownPreview } from './editor-lazy-views'
import { EditorConflictReviewSurface } from './conflict-review/EditorConflictReviewSurface'
import { EditorDiffFileSurface } from './panel/EditorDiffFileSurface'
import { EditorEditFileSurface } from './panel/EditorEditFileSurface'
import { EditorFileLoadErrorView } from './loading/EditorFileLoadErrorView'
import { MarkdownPreviewSizeGate } from './markdown-preview/render-tree/MarkdownPreviewSizeGate'
import {
  HOST_STARTED,
  USER_RETRY,
  type FileContent,
  type ReloadContentOptions
} from './loading/editor-panel-content-types'
import { buildFileViewPreferenceKey as buildPdfScalePreferenceKey } from './view-mode/file-view-preference-storage'
import { useTranslate } from '@/i18n/use-translate'
import { useEditorConflictNavigation } from './conflict-review/useEditorConflictNavigation'
import { useMarkdownDocuments } from './markdown/documents/useMarkdownDocuments'
import type { MarkdownRenderState } from './markdown/render-mode/markdown-render-mode'

// Retry is a user act: it may start a stopped WSL distro.

const noopCloseMarkdownTableOfContents = (): void => {}

export function getMarkdownSourceLineOffset(frontMatterRaw: string): number {
  let offset = 0
  for (let index = 0; index < frontMatterRaw.length; index++) {
    const code = frontMatterRaw.charCodeAt(index)
    if (code === 13) {
      offset++
      if (frontMatterRaw.charCodeAt(index + 1) === 10) {
        index++
      }
      continue
    }
    if (code === 10) {
      offset++
    }
  }
  return offset
}

export function EditorContent(props: {
  activeFile: OpenFile
  viewStateScopeId: string
  fileContents: Record<string, FileContent>
  diffContents: Record<string, GitDiffResult>
  editBuffers: Record<string, string>
  openFiles: OpenFile[]
  worktreeEntries: GitStatusEntry[]
  resolvedLanguage: string
  isMarkdown: boolean
  isMermaid: boolean
  isSvg?: boolean
  isCsv: boolean
  isNotebook: boolean
  customEditor?: ActivePluginCustomEditor | null
  mdViewMode: MarkdownViewMode
  inlineMarkdownRenderState: MarkdownRenderState | null
  isChangesMode: boolean
  sideBySide: boolean
  showMarkdownTableOfContents?: boolean
  showMarkdownFrontmatter?: boolean
  onCloseMarkdownTableOfContents?: () => void
  markdownAnnotationsEnabled?: boolean
  pendingEditorReveal: PendingEditorReveal | null
  handleContentChange: (content: string) => void
  handleContentChangeForFile: (file: OpenFile, content: string) => void
  handleDirtyStateHint: (dirty: boolean) => void
  handleSave: (content: string) => Promise<boolean>
  handleSaveForFile: (file: OpenFile, content: string) => Promise<boolean>
  reloadContent: (file: OpenFile, options?: ReloadContentOptions) => void
}): React.JSX.Element {
  const {
    activeFile,
    viewStateScopeId,
    fileContents,
    editBuffers,
    resolvedLanguage,
    isMarkdown,
    isSvg = false,
    customEditor = null,
    mdViewMode,
    showMarkdownTableOfContents = false,
    showMarkdownFrontmatter = false,
    onCloseMarkdownTableOfContents = noopCloseMarkdownTableOfContents,
    markdownAnnotationsEnabled = true,
    handleSave,
    reloadContent
  } = props
  const t = useTranslate()
  const editorViewStateKey =
    viewStateScopeId === activeFile.id
      ? activeFile.id
      : `${activeFile.filePath}::${viewStateScopeId}`
  const diffViewStateKey =
    viewStateScopeId === activeFile.id ? activeFile.id : `${activeFile.id}::${viewStateScopeId}`
  const markdownPreviewViewStateKey = `${diffViewStateKey}:preview`
  // Why: only the single-pane edit path gets PDF scroll memory — diff and conflict review mount several viewers on one path.
  const pdfViewStateKey = `${editorViewStateKey}:pdf`
  // Scope durable PDF zoom by owner: identical paths can belong to different worktrees or remote hosts.
  const pdfPreferenceKey = buildPdfScalePreferenceKey(activeFile)
  const monacoLanguage = resolvedLanguage === 'notebook' ? 'json' : resolvedLanguage
  const reloadOpenCheckRunDetailsTab = useAppStore((state) => state.reloadOpenCheckRunDetailsTab)
  const markdownDocuments = useMarkdownDocuments(activeFile, isMarkdown, mdViewMode, handleSave)
  const getConflictNavigation = useEditorConflictNavigation()
  const activeConflictEntry =
    props.worktreeEntries.find((entry) => entry.path === activeFile.relativePath) ?? null

  if (activeFile.mode === 'git-graph') {
    return (
      <GitGraphTab
        key={activeFile.worktreeId}
        worktreeId={activeFile.worktreeId}
        tabId={viewStateScopeId}
      />
    )
  }

  if (activeFile.mode === 'check-details') {
    const checkRunDetails = activeFile.checkRunDetails
    if (!checkRunDetails) {
      return (
        <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
          {t('auto.components.editor.EditorContent.6c4f1a8d2e', 'Check details are unavailable.')}
        </div>
      )
    }
    const details = checkRunDetails.details
    return (
      <CheckRunDetailsPanel
        key={JSON.stringify([activeFile.id, viewStateScopeId, checkRunDetails.contextKey])}
        tabId={activeFile.id}
        viewStateScopeId={viewStateScopeId}
        contextKey={checkRunDetails.contextKey}
        check={checkRunDetails.check}
        details={details}
        loading={checkRunDetails.loading}
        error={checkRunDetails.error}
        openUrl={details?.detailsUrl ?? details?.url ?? checkRunDetails.check.url}
        worktreeId={activeFile.worktreeId}
        onRefresh={() => {
          void reloadOpenCheckRunDetailsTab(activeFile.id)
        }}
      />
    )
  }

  if (activeFile.mode === 'conflict-review') {
    return (
      <EditorConflictReviewSurface
        activeFile={activeFile}
        viewStateScopeId={viewStateScopeId}
        fileContents={fileContents}
        editBuffers={editBuffers}
        openFiles={props.openFiles}
        worktreeEntries={props.worktreeEntries}
        pendingEditorReveal={props.pendingEditorReveal}
        getConflictNavigation={getConflictNavigation}
        handleContentChangeForFile={props.handleContentChangeForFile}
        handleSaveForFile={props.handleSaveForFile}
        reloadContent={reloadContent}
      />
    )
  }

  if (isCombinedDiffTab(activeFile)) {
    return (
      <CombinedDiffViewer
        key={viewStateScopeId}
        file={activeFile}
        viewStateKey={diffViewStateKey}
        viewStateScopeId={viewStateScopeId}
      />
    )
  }

  if (activeFile.mode === 'markdown-preview') {
    const fileContent = fileContents[activeFile.id]
    if (!fileContent) {
      return (
        <div className="flex items-center justify-center h-full text-muted-foreground text-sm">
          {t('auto.components.editor.EditorContent.37a0e81fa6', 'Loading preview...')}
        </div>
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
    if (fileContent.isBinary) {
      return (
        <div className="flex h-full items-center justify-center px-6 text-center text-sm text-muted-foreground">
          {t(
            'auto.components.editor.EditorContent.8608ce4cb1',
            'Markdown preview is unavailable for binary files.'
          )}
        </div>
      )
    }
    const previewSourceFileId = activeFile.markdownPreviewSourceFileId ?? activeFile.filePath
    const previewContent = editBuffers[previewSourceFileId] ?? fileContent.content
    return (
      <div className="min-h-0 flex-1">
        <MarkdownPreviewSizeGate content={previewContent}>
          <MarkdownPreview
            key={`${viewStateScopeId}:${markdownPreviewViewStateKey}`}
            content={previewContent}
            filePath={activeFile.filePath}
            sourceFileId={previewSourceFileId}
            sourceWorktreeId={activeFile.worktreeId}
            sourceRelativePath={activeFile.relativePath}
            sourceRuntimeEnvironmentId={activeFile.runtimeEnvironmentId}
            scrollCacheKey={markdownPreviewViewStateKey}
            initialAnchor={activeFile.markdownPreviewAnchor ?? null}
            showTableOfContents={showMarkdownTableOfContents}
            onCloseTableOfContents={onCloseMarkdownTableOfContents}
            markdownAnnotationsEnabled={markdownAnnotationsEnabled}
            {...markdownDocuments.previewProps}
          />
        </MarkdownPreviewSizeGate>
      </div>
    )
  }

  const fileView = {
    activeFile,
    viewStateScopeId,
    diffViewStateKey,
    diffContent: props.diffContents[activeFile.id],
    editBuffer: editBuffers[activeFile.id],
    isMarkdown,
    mdViewMode,
    sideBySide: props.sideBySide,
    showMarkdownTableOfContents,
    onCloseMarkdownTableOfContents,
    markdownAnnotationsEnabled,
    markdownDocuments,
    reloadContent
  }
  if (activeFile.mode === 'edit') {
    return (
      <EditorEditFileSurface
        {...fileView}
        editorViewStateKey={editorViewStateKey}
        pdfViewStateKey={pdfViewStateKey}
        pdfPreferenceKey={pdfPreferenceKey}
        fileContent={fileContents[activeFile.id]}
        activeConflictEntry={activeConflictEntry}
        monacoLanguage={monacoLanguage}
        isMermaid={props.isMermaid}
        isSvg={isSvg}
        isCsv={props.isCsv}
        isNotebook={props.isNotebook}
        customEditor={customEditor}
        inlineMarkdownRenderState={props.inlineMarkdownRenderState}
        isChangesMode={props.isChangesMode}
        showMarkdownFrontmatter={showMarkdownFrontmatter}
        pendingEditorReveal={props.pendingEditorReveal}
        getConflictNavigation={getConflictNavigation}
        getMarkdownSourceLineOffset={getMarkdownSourceLineOffset}
        handleContentChange={props.handleContentChange}
        handleDirtyStateHint={props.handleDirtyStateHint}
        handleSave={handleSave}
      />
    )
  }

  return (
    <EditorDiffFileSurface
      {...fileView}
      resolvedLanguage={monacoLanguage}
      onContentChange={props.handleContentChange}
      onSave={handleSave}
    />
  )
}
