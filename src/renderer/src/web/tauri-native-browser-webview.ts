import type { BrowserWebviewElement } from '../../../shared/desktop-api/browser-webview-element'
import { invokeNative, isTauriNativeHost, listenNative } from './tauri-native-host'
import { buildTauriBrowserWebviewTag } from './tauri-native-browser-webview-tag'
import type { TauriBrowserPageEvent as BrowserPageEvent } from './tauri-native-browser-events'
import {
  applyPageEventToGuestMetadata,
  initTauriNativeBrowserGuestMetadata,
  recordNativeBrowserPageHistory,
  retireTauriNativeBrowserGuestMetadata,
  updateTauriNativeBrowserGuestMetadata
} from './tauri-native-browser-guest-metadata'
import {
  readFallbackPageBounds,
  syncTauriNativeBrowserViewportLayout,
  type TauriNativeBrowserBounds
} from './tauri-native-browser-viewport-layout'

type BrowserAnnotationViewportMessage = {
  browserPageId: string
  message: string
}

export type NativeBrowserPage = {
  browserPageId: string
  element: HTMLDivElement
  url: string
  title: string
  httpStatus: number | null
  loading: boolean
  hasLoadError: boolean
  navigationQueued: boolean
  zoomLevel: number
  history: string[]
  historyIndex: number
  lastBounds: TauriNativeBrowserBounds | null
  lastVisible: boolean | null
  destroyed: boolean
  ready: Promise<void>
}

const nativePages = new Map<string, NativeBrowserPage>()
let pageEventUnsubscribe: (() => void) | null = null

function ensurePageEventListener(): void {
  if (pageEventUnsubscribe || !isTauriNativeHost()) {
    return
  }
  pageEventUnsubscribe = listenNative<BrowserPageEvent>('browser:page-event', dispatchPageEvent)
  listenNative<BrowserAnnotationViewportMessage>('browser:annotation-viewport-message', (event) => {
    const page = nativePages.get(event.browserPageId)
    if (!page || page.destroyed) {
      return
    }
    dispatchElementEvent(page, 'console-message', { message: event.message })
  })
}

function defineEventProperties(event: Event, properties: Record<string, unknown>): void {
  for (const [key, value] of Object.entries(properties)) {
    Object.defineProperty(event, key, {
      configurable: true,
      enumerable: true,
      value
    })
  }
}

function dispatchElementEvent(
  page: NativeBrowserPage,
  eventType: string,
  properties: Record<string, unknown> = {}
): void {
  const event = new Event(eventType)
  defineEventProperties(event, properties)
  page.element.dispatchEvent(event)
}

function dispatchPageEvent(event: BrowserPageEvent): void {
  const page = nativePages.get(event.browserPageId)
  if (!page || page.destroyed) {
    return
  }
  if (event.url && event.isMainFrame !== false && event.eventType !== 'http-status-changed') {
    page.url = event.url
  }
  if (event.title !== null && event.title !== undefined) {
    page.title = event.title
  }
  // Same-document commits extend history like full ones; load-commit stays full-navigation-only.
  if (
    (event.eventType === 'did-navigate' || event.eventType === 'did-navigate-in-page') &&
    event.url &&
    event.isMainFrame !== false
  ) {
    recordNativeBrowserPageHistory(page, event.url)
    if (event.eventType === 'did-navigate') {
      dispatchElementEvent(page, 'load-commit', { url: event.url, isMainFrame: true })
    }
  }
  applyPageEventToGuestMetadata(page, event)
  if (event.eventType === 'did-stop-loading' && !page.hasLoadError) {
    dispatchElementEvent(page, 'did-finish-load')
  }
  dispatchElementEvent(page, event.eventType, {
    url: event.url ?? page.url,
    title: event.title ?? page.title,
    isMainFrame: event.isMainFrame ?? true,
    isInPlace: event.isInPlace ?? false,
    errorCode: event.errorCode,
    errorDescription: event.errorDescription,
    validatedURL: event.validatedUrl,
    httpStatus: page.httpStatus,
    favicons: event.favicons,
    reason: event.reason,
    exitCode: event.exitCode
  })
}

function invokeBrowserPageCommand<T>(
  page: NativeBrowserPage,
  command: string,
  args: Record<string, unknown>
): Promise<T | undefined> {
  if (
    command !== 'mio_browser_close' &&
    (page.destroyed || nativePages.get(page.browserPageId) !== page)
  ) {
    return Promise.resolve(undefined)
  }
  return page.ready.then(() => {
    if (
      command !== 'mio_browser_close' &&
      (page.destroyed || nativePages.get(page.browserPageId) !== page)
    ) {
      return undefined
    }
    return invokeNative<T>(command, { args })
  })
}

function setNativeBounds(page: NativeBrowserPage): void {
  void invokeBrowserPageCommand(page, 'mio_browser_set_bounds', {
    browserPageId: page.browserPageId,
    bounds: readFallbackPageBounds(page.element)
  })
}

function queueNavigation(page: NativeBrowserPage, url: string): void {
  page.navigationQueued = true
  page.hasLoadError = false
  page.url = url
  page.httpStatus = null
  recordNativeBrowserPageHistory(page, url)
  void invokeBrowserPageCommand(page, 'mio_browser_navigate', {
    browserPageId: page.browserPageId,
    url
  })
}

function closeNativePage(page: NativeBrowserPage): void {
  if (page.destroyed) {
    return
  }
  page.destroyed = true
  page.loading = false
  page.httpStatus = null
  retireTauriNativeBrowserGuestMetadata(page)
  void invokeBrowserPageCommand(page, 'mio_browser_close', {
    browserPageId: page.browserPageId
  })
    .then(() => dispatchElementEvent(page, 'destroyed'))
    .catch(() => {})
  nativePages.delete(page.browserPageId)
}

export function hasTauriNativeBrowserPage(browserPageId: string): boolean {
  return nativePages.has(browserPageId)
}

export function getTauriNativeBrowserPageInfo(browserPageId: string): {
  url: string
  title: string
  loading: boolean
  httpStatus: number | null
} | null {
  const page = nativePages.get(browserPageId)
  return page && !page.destroyed
    ? {
        url: page.url,
        title: page.title,
        loading: page.loading,
        httpStatus: page.httpStatus
      }
    : null
}

export function removeTauriNativeBrowserPage(browserPageId: string): void {
  const page = nativePages.get(browserPageId)
  if (!page) {
    return
  }
  closeNativePage(page)
  page.element.remove()
}

export function syncTauriNativeBrowserWebviewBounds(browserPageId: string): void {
  const page = nativePages.get(browserPageId)
  if (page && !page.destroyed) {
    setNativeBounds(page)
  }
}

export function syncTauriNativeBrowserWebviewLayout(browserPageId: string): void {
  const page = nativePages.get(browserPageId)
  if (page) {
    syncTauriNativeBrowserViewportLayout(page, (command, args) =>
      invokeBrowserPageCommand(page, command, args)
    )
  }
}

export function setTauriNativeBrowserWebviewVisible(browserPageId: string, visible: boolean): void {
  const page = nativePages.get(browserPageId)
  if (!page || page.destroyed) {
    return
  }
  page.lastVisible = visible
  setNativeBounds(page)
  void invokeBrowserPageCommand(page, 'mio_browser_set_visible', { browserPageId, visible }).catch(
    () => {}
  )
}

export function createTauriNativeBrowserWebview({
  browserPageId,
  container,
  partition,
  visible,
  appendToContainer = true
}: {
  browserPageId: string
  container?: HTMLDivElement
  partition: string
  visible: boolean
  appendToContainer?: boolean
}): BrowserWebviewElement {
  ensurePageEventListener()
  const element = document.createElement('div')
  const removeElement = element.remove.bind(element)
  element.dataset.tauriBrowserPageId = browserPageId
  element.setAttribute('partition', partition)
  element.style.position = 'absolute'
  element.style.inset = '0'
  element.style.width = '100%'
  element.style.height = '100%'
  element.style.border = 'none'
  element.style.background = 'var(--background)'
  element.style.visibility = 'hidden'
  element.setAttribute('aria-hidden', 'true')

  const page: NativeBrowserPage = {
    browserPageId,
    element,
    url: 'about:blank',
    title: '',
    httpStatus: null,
    loading: false,
    hasLoadError: false,
    navigationQueued: false,
    zoomLevel: 0,
    history: ['about:blank'],
    historyIndex: 0,
    lastBounds: null,
    lastVisible: visible,
    destroyed: false,
    ready: Promise.resolve()
  }
  nativePages.set(browserPageId, page)
  initTauriNativeBrowserGuestMetadata(page)
  if (appendToContainer && container) {
    container.appendChild(element)
  }
  page.ready = invokeNative<{ url: string }>('mio_browser_create', {
    args: {
      browserPageId,
      partition,
      bounds: readFallbackPageBounds(element),
      visible
    }
  })
    .then((state) => {
      if (!page.navigationQueued && state.url) {
        page.url = state.url
        page.history = [page.url]
        page.historyIndex = 0
        updateTauriNativeBrowserGuestMetadata(page, 'snapshot')
      }
      dispatchElementEvent(page, 'did-attach')
      if (element.isConnected && !page.destroyed) {
        syncTauriNativeBrowserWebviewLayout(browserPageId)
      }
    })
    .catch((error: unknown) => {
      const description = error instanceof Error ? error.message : 'Tauri browser creation failed'
      nativePages.delete(browserPageId)
      updateTauriNativeBrowserGuestMetadata(page, 'failure', {
        errorPage: true,
        loadError: { code: -1, description, validatedUrl: page.url }
      })
      dispatchElementEvent(page, 'did-fail-load', {
        errorCode: -1,
        errorDescription: description,
        validatedURL: page.url,
        isMainFrame: true
      })
    })

  setNativeBounds(page)
  return buildTauriBrowserWebviewTag(page, {
    queueNavigation,
    invokeCommand: invokeBrowserPageCommand,
    closePage: closeNativePage,
    detachElement: removeElement
  })
}
