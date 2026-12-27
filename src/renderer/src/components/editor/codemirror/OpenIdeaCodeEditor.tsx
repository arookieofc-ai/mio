import { synchronizeCodeMirrorContent } from './codemirror-source-text'
import { EditorAgentSurface } from '../agent/EditorAgentSurface'
import { registerAgentEditor, updateAgentEditor } from '../agent/editor-agent-source'
import { codeMirrorFileText } from './codemirror-file-format'
import { debugFileKey } from '@/store/debug/debug-file-owner'
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useLatestRefEffectAlways } from '@/hooks/useLatestRef'
import { Compartment, type Extension } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import type { MarkdownDocument } from '../../../../../shared/file-listing/file-document'
import { resolveFileEditorWordWrap } from '../../../../../shared/editor/editor-typography'
import { useDocumentDarkTheme } from '@/hooks/theme/use-document-dark-theme'
import { useTranslate } from '@/i18n/use-translate'
import { useEditorTypography } from '@/lib/editor/appearance/use-editor-typography'
import type { WorkspaceResource } from '@/lib/workspace/ownership/workspace-copy-owner'
import { useCodeEditorThemeStore } from '@/store/appearance/code-editor-theme'
import { useAppStore } from '@/store/index'
import { editorSourceWorkspace } from '@/lib/editor/file-operations/editor-source-location'
import { resolveWorkspaceRootForFile } from '@/store/debug/debug-session-paths'
import {
  clearEditorEditRequests,
  useCodeIntelligenceStore
} from '@/store/code-intelligence/use-code-intelligence-store'
import { LARGE_FILE_HIGHLIGHT_LIMIT } from './codemirror-languages'
import { createCodeMirrorPresentation } from './codemirror-presentation'
import { useCodeMirrorReveal, type CodeMirrorRevealProps } from './use-codemirror-reveal'
import {
  createCodeMirrorEditorState,
  installCodeMirrorScrollTracking,
  restoreCodeMirrorViewState,
  retainCodeMirrorHistory,
  snapshotCodeMirrorViewState
} from './codemirror-view-state'
import { externalSyncAnnotation, type BreakpointPopoverRequest } from './breakpoint-gutter'
import { projectCoverageGutter } from './project-coverage-gutter'
import { sourceTestGutter } from './source-test-gutter'
import { createCodeIntelExtensionBundle } from './codemirror-code-intel-bundle'
import { notifyLspDidSave } from './code-lsp-sync'
import {
  createEditorNavigationActions,
  runCodeEditorClipboardCommand
} from './code-navigation-actions'
import {
  createCodeMirrorDebugExtensions,
  createSaveAndDebugKeymap,
  triggerSmartStepFromEditorView
} from './debug-editor-keymap'
import type { DebugValueInspectRequest } from './debug-inline-values'
import { CodeIntelligenceOverlays } from '../code-intelligence/CodeIntelligenceOverlays'
import { EditorDebugBar } from '../debug/EditorDebugBar'
import { CodeBreadcrumbs } from '../code-intelligence/CodeBreadcrumbs'
import { createEditorBreadcrumbChannel } from './editor-breadcrumb-channel'
import { EditorDebugFooter } from '../debug/EditorDebugFooter'
import { bookmarkScopeForEditor } from '@/lib/editor/bookmarks/editor-bookmark-workspace'
import { createEditorBookmarkExtension } from './editor-bookmark-extension'
import { stickyScopeScroll } from './sticky-scope-scroll'
import { trackRecentCodeLocations } from './recent-code-location-extension'
import { isOpenIdeaLibraryPath } from '../../../../../shared/editor/openidea-library-path'

type OpenIdeaCodeEditorProps = CodeMirrorRevealProps & {
  fileId: string
  filePath: string
  viewStateKey: string
  viewStateId?: string
  relativePath: string
  language: string
  onContentChange: (content: string) => void
  onSave: (content: string) => void
  markdownDocuments?: MarkdownDocument[]
  worktreeId?: string
  noteSource?: WorkspaceResource
  markdownAnnotationsEnabled?: boolean
  conflictDecorationsEnabled?: boolean
  readOnly?: boolean
  liveTail?: boolean
  autoHeight?: boolean
}

export default function OpenIdeaCodeEditor(props: OpenIdeaCodeEditorProps): React.JSX.Element {
  const {
    fileId,
    filePath,
    viewStateKey,
    viewStateId,
    relativePath,
    content,
    language,
    onContentChange,
    onSave,
    revealLine,
    worktreeId,
    noteSource,
    conflictDecorationsEnabled = false,
    readOnly = false,
    passiveMirror = false,
    liveTail = false,
    autoHeight = false
  } = props
  const containerRef = useRef<HTMLDivElement | null>(null)
  const launchDebugRef = useRef<(() => void) | null>(null)
  const viewRef = useRef<EditorView | null>(null)
  const [presentation] = useState(createCodeMirrorPresentation)
  const [breadcrumbs] = useState(createEditorBreadcrumbChannel)
  const bookmarksCompartmentRef = useRef(new Compartment())
  const [bpPopover, setBpPopover] = useState<BreakpointPopoverRequest | null>(null)
  const [valueInspect, setValueInspect] = useState<
    (DebugValueInspectRequest & { filePath: string }) | null
  >(null)

  const t = useTranslate()
  const typography = useEditorTypography()
  const documentDark = useDocumentDarkTheme()
  const editorBase = useCodeEditorThemeStore((s) => s.override?.base)
  const isDark = editorBase ? editorBase === 'dark' : documentDark
  const editorWordWrap = useAppStore(
    (s) => resolveFileEditorWordWrap(s.settings?.editorWordWrap) === 'on'
  )
  const bookmarkScope = useAppStore((s) =>
    passiveMirror || autoHeight ? null : bookmarkScopeForEditor(fileId, filePath, s)
  )
  const isLargeFile = content.length > LARGE_FILE_HIGHLIGHT_LIMIT
  const workspaceRoot = resolveWorkspaceRootForFile(filePath, relativePath, worktreeId)
  const debugContext = useMemo(
    () => ({ filePath, worktreeId, workspaceRoot, source: noteSource }),
    [filePath, worktreeId, workspaceRoot, noteSource]
  )
  const fileKey = debugFileKey(debugContext)
  const runToCursorTitle = t('auto.components.editor.debug.runToCursorTitle', 'Run to Cursor')
  const resumeProgramTitle = t('auto.components.editor.debug.resumeProgramTitle', 'Resume Program')

  // Mount per file and view mode. Other updates use CodeMirror compartments.
  const editorSnapshot = {
    fileId,
    filePath,
    fileKey,
    workspaceRoot,
    worktreeId,
    noteSource,
    content,
    language,
    typography,
    isDark,
    editorWordWrap,
    conflictDecorationsEnabled,
    isLargeFile,
    autoHeight,
    readOnly,
    passiveMirror,
    liveTail,
    revealLine,
    runToCursorTitle,
    resumeProgramTitle,
    onContentChange,
    onSave
  }
  const propsRef = useRef(editorSnapshot)
  useLatestRefEffectAlways(propsRef, editorSnapshot)

  useEffect(() => {
    const parent = containerRef.current
    if (!parent) {
      return
    }

    const saveAndDebugKeymap = createSaveAndDebugKeymap(() => ({
      filePath: propsRef.current.filePath,
      fileKey: propsRef.current.fileKey,
      readOnly: propsRef.current.readOnly,
      launchDebug: launchDebugRef.current,
      onSave: (saved) => {
        notifyLspDidSave(getNavCtx(), saved.doc.toString())
        propsRef.current.onSave(codeMirrorFileText(saved))
      }
    }))

    const handleInspectValue = (req: DebugValueInspectRequest): void => {
      setValueInspect({ ...req, filePath: propsRef.current.filePath })
    }

    const getNavCtx = () => ({
      fileId: propsRef.current.fileId,
      viewId: viewStateKey,
      filePath: propsRef.current.filePath,
      fileKey: propsRef.current.fileKey,
      workspaceRoot: propsRef.current.workspaceRoot,
      worktreeId: propsRef.current.worktreeId,
      source: propsRef.current.noteSource,
      language: propsRef.current.language,
      readOnly: propsRef.current.readOnly
    })

    const context = getNavCtx()
    const navigationWorkspace = editorSourceWorkspace(context)
    const interactive = !passiveMirror && !autoHeight
    const workspaceDocument = interactive && !isOpenIdeaLibraryPath(context.filePath)
    const debugExtensions: Extension[] = workspaceDocument
      ? createCodeMirrorDebugExtensions({
          filePath: propsRef.current.filePath,
          fileKey,
          runToCursor: propsRef.current.runToCursorTitle,
          resume: propsRef.current.resumeProgramTitle,
          onOpenBreakpointPopover: (req) => setBpPopover(req),
          onInspectValue: handleInspectValue
        })
      : []

    const codeIntelExtensions = createCodeIntelExtensionBundle(interactive, getNavCtx, breadcrumbs)

    const historyOwner =
      interactive && !context.readOnly && !propsRef.current.liveTail
        ? { fileId: context.fileId, fileKey, viewStateKey }
        : null
    const state = createCodeMirrorEditorState(historyOwner, {
      doc: propsRef.current.content,
      extensions: [
        bookmarksCompartmentRef.current.of([]),
        workspaceDocument && navigationWorkspace
          ? projectCoverageGutter(filePath, navigationWorkspace)
          : [],
        workspaceDocument && navigationWorkspace
          ? sourceTestGutter(filePath, navigationWorkspace)
          : [],
        ...debugExtensions,
        ...codeIntelExtensions,
        interactive && !propsRef.current.liveTail ? stickyScopeScroll : [],
        interactive && navigationWorkspace && !propsRef.current.liveTail
          ? trackRecentCodeLocations(navigationWorkspace, filePath, viewStateKey)
          : [],
        saveAndDebugKeymap,
        ...presentation.extensions(propsRef.current),
        EditorView.updateListener.of((update) => {
          updateAgentEditor(viewStateKey, update)
          if (
            update.docChanged &&
            !update.transactions.some((tr) => tr.annotation(externalSyncAnnotation)) &&
            !propsRef.current.readOnly
          ) {
            propsRef.current.onContentChange(codeMirrorFileText(update.state))
          }
          if (update.selectionSet && !propsRef.current.passiveMirror) {
            const head = update.state.selection.main.head
            const lineInfo = update.state.doc.lineAt(head)
            useAppStore.getState().setEditorCursorLine(propsRef.current.fileId, lineInfo.number)
            useCodeIntelligenceStore
              .getState()
              .recordCursorPlace(
                propsRef.current.filePath,
                lineInfo.number,
                head - lineInfo.from + 1,
                navigationWorkspace
              )
          }
        })
      ]
    })

    const view = new EditorView({ state, parent })
    viewRef.current = view
    const unregisterAgentEditor =
      workspaceDocument && !liveTail ? registerAgentEditor(view, getNavCtx) : undefined

    const stopScrollTracking = propsRef.current.autoHeight
      ? () => {}
      : installCodeMirrorScrollTracking(view, viewStateKey)
    restoreCodeMirrorViewState(
      view,
      viewStateKey,
      !propsRef.current.autoHeight && !propsRef.current.revealLine && !propsRef.current.liveTail
    )
    if (propsRef.current.liveTail && !propsRef.current.autoHeight) {
      requestAnimationFrame(() => {
        if (view.dom.isConnected) {
          view.scrollDOM.scrollTop = view.scrollDOM.scrollHeight
        }
      })
    }

    return () => {
      unregisterAgentEditor?.()
      clearEditorEditRequests(viewStateKey)
      stopScrollTracking()
      snapshotCodeMirrorViewState(view, viewStateKey)
      if (
        historyOwner &&
        !view.state.readOnly &&
        useAppStore
          .getState()
          .openFiles.some(
            (file) =>
              file.id === historyOwner.fileId &&
              file.mode === 'edit' &&
              file.filePath === context.filePath &&
              !file.readOnly
          )
      ) {
        retainCodeMirrorHistory(view.state, historyOwner)
      }
      viewRef.current = null
      view.destroy()
    }
    // Mount fresh instance per file/container; subsequent prop updates use compartments.
    // fileKey derives from filePath, so listing both keeps the mount semantics.
  }, [
    filePath,
    fileKey,
    viewStateKey,
    presentation,
    breadcrumbs,
    passiveMirror,
    autoHeight,
    liveTail
  ])

  useEffect(() => {
    viewRef.current?.dispatch({
      effects: bookmarksCompartmentRef.current.reconfigure(
        bookmarkScope
          ? createEditorBookmarkExtension({
              scope: bookmarkScope,
              path: filePath,
              fileId,
              viewId: viewStateId ?? viewStateKey
            })
          : []
      )
    })
  }, [bookmarkScope, fileId, fileKey, filePath, viewStateId, viewStateKey])

  useEffect(() => {
    const view = viewRef.current
    if (!view) {
      return
    }
    synchronizeCodeMirrorContent(view, content, liveTail && !autoHeight)
  }, [autoHeight, content, liveTail])

  useEffect(() => {
    const view = viewRef.current
    if (!view) {
      return
    }
    view.dispatch({
      effects: presentation.reconfigure({
        filePath,
        language,
        typography,
        autoHeight,
        isDark,
        readOnly,
        editorWordWrap,
        conflictDecorationsEnabled,
        isLargeFile
      })
    })
  }, [
    autoHeight,
    conflictDecorationsEnabled,
    editorWordWrap,
    filePath,
    isDark,
    isLargeFile,
    language,
    presentation,
    readOnly,
    typography
  ])

  useCodeMirrorReveal(viewRef, props)

  const showDebugBar = !readOnly && !passiveMirror && !autoHeight
  const navigationActions = createEditorNavigationActions(viewRef, {
    filePath,
    workspaceRoot,
    language,
    readOnly
  })

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      {showDebugBar ? (
        <EditorDebugBar
          context={debugContext}
          relativePath={relativePath}
          launchRef={launchDebugRef}
        />
      ) : null}
      {passiveMirror || autoHeight || liveTail ? (
        <div ref={containerRef} className="min-h-0 flex-1 overflow-hidden" />
      ) : (
        <div className="@container/agent relative min-h-0 flex-1 overflow-hidden">
          <div ref={containerRef} className="h-full min-h-0" />
          <EditorAgentSurface viewId={viewStateKey} />
        </div>
      )}
      {!passiveMirror && !autoHeight && (
        <CodeBreadcrumbs channel={breadcrumbs} filePath={filePath} />
      )}
      <CodeIntelligenceOverlays
        viewId={viewStateKey}
        filePath={filePath}
        workspaceRoot={workspaceRoot}
        bpPopover={bpPopover}
        valueInspect={valueInspect}
        onCloseBpPopover={() => setBpPopover(null)}
        onCloseValueInspect={() => setValueInspect(null)}
        onRunContextCommand={(command) =>
          runCodeEditorClipboardCommand(viewRef.current, readOnly, command)
        }
      />
      {showDebugBar ? (
        <EditorDebugFooter
          viewId={viewStateKey}
          context={debugContext}
          language={language}
          navigationActions={navigationActions}
          onSmartStepInto={() => triggerSmartStepFromEditorView(viewRef.current, fileKey)}
          onOpenOutline={navigationActions.onOpenOutline}
        />
      ) : null}
    </div>
  )
}
