import type {
  BrowserWebviewElement,
  BrowserWebviewDidFailLoadEvent
} from '../../../../../shared/desktop-api/browser-webview-element'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useLatestLayoutRef } from '@/hooks/useLatestRef'
import { useLatestHandler } from '@/lib/use-latest-handler'
import { AlertCircle, Loader2 } from 'lucide-react'
import type {
  DocPreviewFileFailure,
  DocPreviewFileFailureReason
} from '../../../../../shared/document-preview/doc-preview-scheme'
import type { HtmlDocPreviewProps } from './html-doc-preview-props'
import {
  advanceAcrossBrowserPageConversion,
  returnAcrossBrowserPageConversion
} from '@/lib/browser/history/browser-page-conversion-history'
import { BrowserGuestAnnotateOverlays } from '@/components/browser-pane/annotate/browser-guest-annotate-overlays'
import { attachDocPreviewWebview } from './doc-preview-webview-attach'
import { setBrowserGuestVisible } from '../host-guest/browser-guest-activity'
import { registerDocumentPreview } from '@/lib/browser/navigation/reopen-file-preview'
import {
  buildDocPreviewGrantRequest,
  ensureDocPreviewGrant,
  releaseDocPreviewGrant,
  type DocPreviewGrantHandle
} from '@/lib/browser/documents/doc-preview-grants'
import { selectWorktreeHostDisplayLabel } from '@/runtime/hosts/display/execution-host-display-label'
import { translate } from '@/i18n/i18n'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store/index'
import { openDocPreviewExternally, openDocPreviewSource } from './doc-preview-document-actions'
import {
  DocPreviewDirectoryAccessBanner,
  useDocPreviewDirectoryAccess
} from './doc-preview-directory-access'
import { buildDocPreviewDocumentIdentity } from './doc-preview-document-identity'
import { docPreviewNotices } from './doc-preview-failure-messages'
import { DocPreviewUnavailable } from './doc-preview-unavailable'
import { DocPreviewToolbar } from './doc-preview-toolbar'
import { buildDocPreviewShareControl } from './doc-preview-artifact-share'
import { useDocPreviewWebviewHistory } from './doc-preview-webview-history'
import { useDocPreviewGuestFocus } from './use-doc-preview-guest-focus'
import { useDocPreviewGuestTools } from './use-doc-preview-guest-tools'
import {
  cacheRemoteDocPreviewEntry,
  subscribeRemoteDocPreviewResources
} from './doc-preview-remote-resource-cache'
import { useConfirmationDialog } from '@/components/dismiss/confirmation/confirmation-dialog-context'
import { formatClipboardFilePath } from '@/lib/clipboard/clipboard-file-path'
import { getOpenFileRevealOwner } from '@/lib/files/os-open/reveal-in-file-manager'
import { subscribeDocPreviewExternalLinkConfirmation } from './doc-preview-external-link-confirmation'
import { TextTooltip } from '@/components/ui/tooltip'

type PreviewState = 'loading' | 'ready' | 'unavailable'

const MAX_ASSET_FAILURES = 50

export function HtmlDocPreview(props: HtmlDocPreviewProps): React.JSX.Element {
  const { previewId, browserWorkspaceId, filePath, relativePath, worktreeId } = props
  const { holdsGuestFocus = false, isActive = true } = props
  const { runtimeEnvironmentId = null, externalSshTargetId = null } = props
  const { convertedFrom = null, convertedTo = null } = props
  const t = useTranslate()
  const confirm = useConfirmationDialog()
  const containerRef = useRef<HTMLDivElement | null>(null)
  const webviewRef = useRef<BrowserWebviewElement | null>(null)
  const isActiveRef = useLatestLayoutRef(isActive)
  const reloadRef = useRef<(() => void) | null>(null)
  const [state, setState] = useState<PreviewState>('loading')
  const [failureReason, setFailureReason] = useState<DocPreviewFileFailureReason | null>(null)
  const [assetFailures, setAssetFailures] = useState<DocPreviewFileFailure[]>([])
  const [downloadBlocked, setDownloadBlocked] = useState(false)
  const [remintCount, setRemintCount] = useState(0)
  const [grant, setGrant] = useState<DocPreviewGrantHandle | null>(null)
  const grantId = grant?.grantId ?? null
  const {
    requests: accessRequests,
    busy: accessRequestBusy,
    offer: offerDirectoryAccess,
    reset: resetDirectoryAccess,
    dismiss: dismissDirectoryAccess,
    allow: allowDirectoryAccess
  } = useDocPreviewDirectoryAccess({ grantId, reloadRef })

  const history = useDocPreviewWebviewHistory(webviewRef)
  const { sync: syncHistory, reset: resetHistory } = history
  // Guest replacement loses history; exhausted history crosses the document/browser conversion in both directions.
  const historyWithConversionCrossings = useMemo(
    () =>
      convertedFrom || convertedTo
        ? {
            ...history,
            canGoBack: history.canGoBack || Boolean(convertedFrom),
            canGoForward: history.canGoForward || Boolean(convertedTo),
            goBack: (): void => {
              if (history.canGoBack) {
                history.goBack()
                return
              }
              if (convertedFrom) {
                returnAcrossBrowserPageConversion(previewId, convertedFrom)
              }
            },
            goForward: (): void => {
              if (history.canGoForward) {
                history.goForward()
                return
              }
              if (convertedTo) {
                advanceAcrossBrowserPageConversion(previewId, convertedTo)
              }
            }
          }
        : history,
    [convertedFrom, convertedTo, history, previewId]
  )

  const worktreeRoot = useAppStore((store) => store.getKnownWorktreeById(worktreeId)?.path ?? null)
  const hostLabel = useAppStore((store) => selectWorktreeHostDisplayLabel(store, worktreeId))
  const identity = useMemo(
    () => buildDocPreviewDocumentIdentity({ filePath, worktreeRoot, hostLabel }),
    [filePath, hostLabel, worktreeRoot]
  )
  const isUnavailable = state === 'unavailable' || failureReason !== null
  const {
    grab,
    markup,
    annotationSend,
    grabAnnotations,
    browserOverlayViewport,
    handleAnnotationViewportMessage,
    resetBrowserOverlayViewport,
    elementTools
  } = useDocPreviewGuestTools({
    previewId,
    worktreeId,
    grantId,
    webviewRef,
    containerRef,
    toolsReady: state === 'ready' && !isUnavailable
  })
  const previewDocument = useMemo(
    () => ({ filePath, relativePath, worktreeId, runtimeEnvironmentId, externalSshTargetId }),
    [externalSshTargetId, filePath, relativePath, runtimeEnvironmentId, worktreeId]
  )
  const handleHardReload = useCallback(() => {
    releaseDocPreviewGrant(previewId)
    setRemintCount((count) => count + 1)
  }, [previewId])
  const handleReload = useCallback(() => {
    if (failureReason !== null || state === 'unavailable') {
      handleHardReload()
      return
    }
    reloadRef.current?.()
  }, [failureReason, handleHardReload, state])
  const readPreview = useLatestHandler(() => ({
    webview: webviewRef.current,
    entryUrl: grant?.url,
    currentUrl: webviewRef.current?.getURL() ?? '',
    reload: handleReload,
    ready: state === 'ready' && !isUnavailable,
    failed: isUnavailable && isActive
  }))
  useLayoutEffect(() => registerDocumentPreview(previewId, readPreview), [previewId, readPreview])

  useEffect(() => {
    let disposed = false
    let detach: (() => void) | undefined
    let unsubscribeExternalLinks: (() => void) | undefined
    let loadFailed = false
    const onLoadStarted = (): void => {
      resetBrowserOverlayViewport()
      loadFailed = false
      setFailureReason(null)
      setAssetFailures([])
      setDownloadBlocked(false)
      setState('loading')
    }
    const onLoadStopped = (): void => {
      // Why sync here too: a navigation's history entry is only committed once loading settles.
      syncHistory()
      if (!loadFailed) {
        setState('ready')
      }
    }
    const onLoadFailed = (event: BrowserWebviewDidFailLoadEvent): void => {
      if (!event.isMainFrame || event.errorCode === -3) {
        return
      }
      loadFailed = true
      setState('unavailable')
    }

    setState('loading')
    setFailureReason(null)
    setAssetFailures([])
    resetDirectoryAccess()
    setDownloadBlocked(false)
    setGrant(null)
    resetHistory()
    const request = buildDocPreviewGrantRequest(useAppStore.getState(), worktreeId, filePath)
    if (!request) {
      setState('unavailable')
      return () => {
        disposed = true
      }
    }
    // Subscribe before minting: entry failures arrive out-of-band while the guest paints the error body as text.
    let boundGrantId: string | null = null
    const unsubscribeFailure = window.api.docPreview?.onLoadFailure?.((payload) => {
      if (disposed || payload.grantId !== boundGrantId) {
        return
      }
      // A blocked download is a policy response without a file path, not a document-load failure.
      if (payload.reason === 'download-blocked') {
        setDownloadBlocked(true)
        return
      }
      if (payload.reason === 'authorization-required') {
        offerDirectoryAccess(payload)
        return
      }
      if (payload.relativePath === request.entryRelativePath) {
        setFailureReason(payload.reason)
        return
      }
      setAssetFailures((current) =>
        current.length >= MAX_ASSET_FAILURES ||
        current.some((failure) => failure.relativePath === payload.relativePath)
          ? current
          : [...current, payload]
      )
    })
    const unsubscribeResource = subscribeRemoteDocPreviewResources({
      previewId,
      request,
      getBoundGrantId: () => boundGrantId,
      isDisposed: () => disposed,
      reload: () => reloadRef.current?.()
    })
    void ensureDocPreviewGrant(previewId, request)
      .then((handle) => {
        boundGrantId = handle.grantId
        if (disposed || !containerRef.current) {
          return null
        }
        return cacheRemoteDocPreviewEntry(request, handle.grantId).then(() => handle)
      })
      .then((handle) => {
        if (!handle || disposed || !containerRef.current) {
          return
        }
        unsubscribeExternalLinks = subscribeDocPreviewExternalLinkConfirmation(confirm, {
          grantId: handle.grantId,
          owner: handle.location.owner,
          worktreeId,
          browserWorkspaceId
        })
        const attached = attachDocPreviewWebview({
          previewId,
          container: containerRef.current,
          url: handle.url,
          ariaLabel: translate(
            'auto.components.editor.HtmlDocPreview.previewAriaLabel',
            'HTML preview'
          ),
          onLoadStarted,
          onLoadStopped,
          onLoadFailed,
          onNavigated: syncHistory,
          onViewportMessage: handleAnnotationViewportMessage,
          onTitleUpdated: (event) => {
            useAppStore.getState().updateBrowserPageState(previewId, { title: event.title })
            // A rename only — the mount already recorded this document's visit.
            useAppStore
              .getState()
              .recordWorkspaceDocVisit(
                { kind: 'workspace-doc', worktreeId, filePath },
                event.title,
                { bump: false }
              )
          }
        })
        detach = attached.detach
        reloadRef.current = attached.reload
        webviewRef.current = attached.webview
        setBrowserGuestVisible(previewId, isActiveRef.current)
        // Main binds the grant on first commit; tools need the attached guest pointed at it.
        setGrant(handle)
      })
      .catch(() => {
        if (!disposed) {
          setState('unavailable')
        }
      })

    return () => {
      disposed = true
      reloadRef.current = null
      webviewRef.current = null
      unsubscribeFailure?.()
      unsubscribeResource?.()
      unsubscribeExternalLinks?.()
      detach?.()
    }
  }, [
    browserWorkspaceId,
    confirm,
    filePath,
    isActiveRef,
    offerDirectoryAccess,
    previewId,
    remintCount,
    resetDirectoryAccess,
    handleAnnotationViewportMessage,
    resetBrowserOverlayViewport,
    resetHistory,
    syncHistory,
    worktreeId
  ])

  useEffect(() => {
    setBrowserGuestVisible(previewId, isActive)
    // Eviction removes the guest, not the retained pane; only the selected preview restores it.
    if (isActive && webviewRef.current && !webviewRef.current.isConnected) {
      setRemintCount((count) => count + 1)
    }
  }, [isActive, previewId])

  // Record one visit per document mount; re-minting on hard reload is not a new visit.
  useEffect(() => {
    useAppStore
      .getState()
      .recordWorkspaceDocVisit({ kind: 'workspace-doc', worktreeId, filePath }, null)
  }, [filePath, worktreeId])

  useDocPreviewGuestFocus({
    webviewRef,
    holdsGuestFocus,
    ready: state === 'ready',
    previewId,
    remintCount
  })

  const notices = docPreviewNotices(isUnavailable, downloadBlocked, assetFailures, t)
  const handleOpenSource = (): void => openDocPreviewSource(previewDocument)

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-editor-surface">
      <DocPreviewToolbar
        identity={identity}
        previewId={previewId}
        worktreeId={worktreeId}
        history={historyWithConversionCrossings}
        onReload={handleReload}
        onHardReload={handleHardReload}
        onCopyPath={() =>
          void window.api.ui.writeClipboardText(
            formatClipboardFilePath(
              identity.absolutePath,
              getOpenFileRevealOwner(useAppStore.getState(), previewDocument)
            )
          )
        }
        onCopyRelativePath={() => void window.api.ui.writeClipboardText(relativePath)}
        onOpenSource={handleOpenSource}
        onOpenExternally={() => openDocPreviewExternally(previewDocument)}
        elementTools={elementTools}
        markupActive={markup.isActive}
        onToggleMarkup={() => (markup.isActive ? markup.cancel() : void markup.start())}
        // Nothing has painted yet on a loading or failed preview, so there is nothing to draw on.
        markupDisabled={isUnavailable || state !== 'ready' || grab.state !== 'idle'}
        shareControl={buildDocPreviewShareControl(filePath, grant?.location ?? null)}
      />
      {notices.map((notice) => (
        <TextTooltip key={notice} text={notice}>
          <div
            className="flex shrink-0 items-center gap-1.5 border-b px-2 py-1 text-xs text-muted-foreground"
            role="status"
          >
            <AlertCircle className="size-3.5 shrink-0" />
            <span className="min-w-0 flex-1 truncate">{notice}</span>
          </div>
        </TextTooltip>
      ))}
      {accessRequests.length > 0 && !isUnavailable ? (
        <DocPreviewDirectoryAccessBanner
          requests={accessRequests}
          busy={accessRequestBusy}
          worktreeRoot={grant?.location.requestBase ?? worktreeRoot}
          onDismiss={dismissDirectoryAccess}
          onAllow={allowDirectoryAccess}
        />
      ) : null}
      <div className="relative flex min-h-0 flex-1 overflow-hidden" ref={containerRef}>
        <BrowserGuestAnnotateOverlays
          markup={markup}
          grab={grab}
          annotationSend={annotationSend}
          grabAnnotations={grabAnnotations}
          containerRef={containerRef}
          webviewRef={webviewRef}
          browserOverlayViewport={browserOverlayViewport}
          worktreeId={worktreeId}
        />
        {state === 'loading' && failureReason === null ? (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-editor-surface">
            <Loader2 className="size-5 animate-spin text-muted-foreground" />
          </div>
        ) : null}
        {isUnavailable ? (
          <DocPreviewUnavailable reason={failureReason} onOpenSource={handleOpenSource} />
        ) : null}
      </div>
    </div>
  )
}
