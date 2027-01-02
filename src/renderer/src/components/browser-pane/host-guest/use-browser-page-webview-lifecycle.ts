import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useLatestLayoutRef } from '@/hooks/useLatestRef'
import { createNonSecureContextUuid as createBrowserUuid } from '../../../../../shared/identifiers/non-secure-context-uuid'
import { useAppStore } from '@/store/index'
import type { BrowserGrabPayload } from '../../../../../shared/browser/element-grab/browser-grab-types'
import type {
  BrowserLoadError,
  BrowserViewportPresetId
} from '../../../../../shared/browser/workspaces/browser-workspace-types'
import { EMPTY_BROWSER_ANNOTATIONS } from '../describe-page/browser-annotation-geometry'
import { syncGuestAnnotationViewportBridge } from '../annotate/viewport/guest-annotation-viewport-bridge'
import {
  attachBrowserPageWebview,
  type AttachBrowserPageWebviewArgs
} from './lifecycle/attach-browser-page-webview'
import { webviewRegistry } from './webview-registry'
import { setBrowserPageWebviewInputLock } from './lifecycle/browser-page-webview'
import type { BrowserPageUrlSetter, BrowserTabPageState } from '../describe-page/browser-page-types'

type BrowserPageWebviewLifecycleArgs = Omit<
  AttachBrowserPageWebviewArgs,
  | 'inputLockedRef'
  | 'isPaintableRef'
  | 'guestRecoveryPendingRef'
  | 'viewportPresetIdRef'
  | 'setGuestRecoveryGeneration'
  | 'syncBrowserAnnotationViewportBridge'
  | 'faviconUrlRef'
  | 'invalidateBrowserAnnotationDocumentRef'
  | 'addBrowserHistoryEntryRef'
  | 'annotationViewportBridgeTokenRef'
  | 'initialBrowserUrlRef'
  | 'validateVisibleGuestRegistrationRef'
> & {
  browserTabLoading: boolean
  browserTabLoadError: BrowserLoadError | null
  isMountAdmitted: boolean
  slotViewport: HTMLDivElement | null
  viewportPresetId: BrowserViewportPresetId | null
  onUpdatePageState: (tabId: string, updates: BrowserTabPageState) => void
  onSetUrl: BrowserPageUrlSetter
  cancelPendingBrowserCapture: () => void
  focusWebviewNow: () => boolean
  pendingAnnotationPayload: BrowserGrabPayload | null
  inputLocked: boolean
  faviconUrl: string | null
}

export function useBrowserPageWebviewLifecycle({
  browserTabLoading: _browserTabLoading,
  browserTabLoadError,
  isMountAdmitted,
  slotViewport,
  viewportPresetId,
  onUpdatePageState,
  onSetUrl,
  cancelPendingBrowserCapture,
  focusWebviewNow,
  pendingAnnotationPayload,
  inputLocked,
  faviconUrl,
  ...attachment
}: BrowserPageWebviewLifecycleArgs): {
  syncBrowserAnnotationViewportBridge: () => void
} {
  const {
    browserTabId,
    browserTabUrl,
    workspaceId,
    worktreeId,
    webviewPartition,
    isActive,
    isPaintable,
    webviewRef,
    browserTabUrlRef,
    activeLoadFailureRef,
    onUpdatePageStateRef,
    focusAddressBarNow,
    onSetUrlRef
  } = attachment
  const [guestRecoveryGeneration, setGuestRecoveryGeneration] = useState(0)
  const guestRecoveryPendingRef = useRef(false)
  const validateVisibleGuestRegistrationRef = useRef<() => void>(() => {})
  const wasPaintableForGuestValidationRef = useRef(isPaintable)
  const inputLockedRef = useRef(inputLocked)
  const faviconUrlRef = useRef<string | null>(faviconUrl)
  const initialBrowserUrlRef = useRef(browserTabUrl)
  // Why: CDP viewport emulation doesn't survive renderer process swaps, so reapply the preset from this ref on every dom-ready.
  const viewportPresetIdRef = useRef(viewportPresetId)
  const addBrowserHistoryEntry = useAppStore((s) => s.addBrowserHistoryEntry)
  const addBrowserHistoryEntryRef = useRef(addBrowserHistoryEntry)
  const createBrowserTab = useAppStore((s) => s.createBrowserTab)
  const isPaintableRef = useRef(isPaintable)
  const annotationViewportBridgeTokenRef = useRef<string>(undefined!)
  annotationViewportBridgeTokenRef.current ??= createBrowserUuid().replaceAll('-', '')
  const isActiveRef = useRef(isActive)
  const pendingAnnotationPayloadRef = useRef(pendingAnnotationPayload)
  const browserAnnotations = useAppStore(
    (s) => s.browserAnnotationsByPageId[browserTabId] ?? EMPTY_BROWSER_ANNOTATIONS
  )
  const browserAnnotationMarkerIds = useAppStore(
    (s) => s.browserAnnotationMarkerIdsByPageId[browserTabId]
  )
  const invalidatePendingCaptureRef = useRef(cancelPendingBrowserCapture)

  useLayoutEffect(() => {
    inputLockedRef.current = inputLocked
    viewportPresetIdRef.current = viewportPresetId
    isActiveRef.current = isActive
    pendingAnnotationPayloadRef.current = pendingAnnotationPayload
    invalidatePendingCaptureRef.current = cancelPendingBrowserCapture
    isPaintableRef.current = isPaintable
  }, [
    cancelPendingBrowserCapture,
    inputLocked,
    isActive,
    isPaintable,
    pendingAnnotationPayload,
    viewportPresetId
  ])

  useLayoutEffect(() => {
    const webview = webviewRef.current
    if (webview) {
      setBrowserPageWebviewInputLock(webview, inputLocked)
    }
  }, [inputLocked, webviewRef])

  useEffect(() => {
    initialBrowserUrlRef.current = browserTabUrl
  }, [browserTabId, browserTabUrl])

  useEffect(() => {
    browserTabUrlRef.current = browserTabUrl
  }, [browserTabUrl, browserTabUrlRef])

  useEffect(() => {
    activeLoadFailureRef.current = browserTabLoadError
  }, [activeLoadFailureRef, browserTabLoadError])

  useEffect(() => {
    onUpdatePageStateRef.current = onUpdatePageState
    onSetUrlRef.current = onSetUrl
    addBrowserHistoryEntryRef.current = addBrowserHistoryEntry
  }, [onSetUrl, onUpdatePageState, addBrowserHistoryEntry, onSetUrlRef, onUpdatePageStateRef])

  const syncBrowserAnnotationViewportBridge = useCallback((): void => {
    const state = useAppStore.getState()
    syncGuestAnnotationViewportBridge({
      toolTargetId: browserTabId,
      annotations: state.browserAnnotationsByPageId[browserTabId] ?? EMPTY_BROWSER_ANNOTATIONS,
      currentDocument: {
        markerIds: state.browserAnnotationMarkerIdsByPageId[browserTabId] ?? [],
        url: browserTabUrlRef.current
      },
      pendingPayload: pendingAnnotationPayloadRef.current,
      surfaceActive: isActiveRef.current,
      token: annotationViewportBridgeTokenRef.current
    })
  }, [browserTabId, browserTabUrlRef])

  const invalidateBrowserAnnotationDocument = useCallback((): void => {
    useAppStore.getState().invalidateBrowserPageAnnotationGeometry(browserTabId)
    invalidatePendingCaptureRef.current()
    pendingAnnotationPayloadRef.current = null
    syncBrowserAnnotationViewportBridge()
  }, [browserTabId, syncBrowserAnnotationViewportBridge])
  const invalidateBrowserAnnotationDocumentRef = useLatestLayoutRef(
    invalidateBrowserAnnotationDocument
  )

  useEffect(() => {
    return attachBrowserPageWebview({
      ...attachment,
      inputLockedRef,
      isPaintableRef,
      guestRecoveryPendingRef,
      viewportPresetIdRef,
      setGuestRecoveryGeneration,
      syncBrowserAnnotationViewportBridge,
      faviconUrlRef,
      invalidateBrowserAnnotationDocumentRef,
      addBrowserHistoryEntryRef,
      annotationViewportBridgeTokenRef,
      initialBrowserUrlRef,
      validateVisibleGuestRegistrationRef
    })
    // Exclude URL changes to avoid cancelling navigation; callbacks read refs. Include partition changes because Electron requires a new guest.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    browserTabId,
    guestRecoveryGeneration,
    workspaceId,
    slotViewport,
    webviewPartition,
    worktreeId,
    createBrowserTab,
    focusAddressBarNow,
    focusWebviewNow,
    syncBrowserAnnotationViewportBridge
  ])

  useEffect(() => {
    const becamePaintable = isPaintable && !wasPaintableForGuestValidationRef.current
    wasPaintableForGuestValidationRef.current = isPaintable
    if ((isPaintable || isMountAdmitted) && !webviewRegistry.has(browserTabId)) {
      setGuestRecoveryGeneration((generation) => generation + 1)
    } else if (becamePaintable) {
      validateVisibleGuestRegistrationRef.current()
    }
  }, [browserTabId, isPaintable, isMountAdmitted])

  useEffect(() => {
    syncBrowserAnnotationViewportBridge()
  }, [
    browserAnnotations,
    browserAnnotationMarkerIds,
    browserTabId,
    browserTabUrl,
    isActive,
    pendingAnnotationPayload,
    syncBrowserAnnotationViewportBridge
  ])

  return {
    syncBrowserAnnotationViewportBridge
  }
}
