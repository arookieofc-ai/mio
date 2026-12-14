// @vitest-environment happy-dom
import type { BrowserWebviewElement } from '../../../../../../shared/desktop-api/browser-webview-element'
import { afterEach, expect, it, vi } from 'vitest'
import type { BrowserClientPageRendererIdentity } from '../../../../../../shared/browser/client-hosting/browser-client-page-renderer-protocol'

import { BrowserClientPageRetainedRegistry } from './browser-client-page-retained-registry'
import { browserClientPageMetadataRevisions } from './browser-client-page-metadata-revisions'
import { clearBrowserGuestMetadata } from '../metadata/browser-guest-metadata-cache'
import { isWebviewDragPassthroughActive } from '../drag/webview-drag-passthrough'

const PAGE: BrowserClientPageRendererIdentity = {
  partition: 'persist:route-a',
  browserPageId: 'page-a',
  pageHostGeneration: 7
}

function createRig(
  options: {
    attachTimeoutMs?: number
    maxPages?: number
    maxPagesPerPartition?: number
  } = {}
) {
  const webviews: BrowserWebviewElement[] = []
  let nextId = 40
  const registry = new BrowserClientPageRetainedRegistry({
    document,
    ...options,
    createWebview: () => {
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: <webview> host element augmented with test stubs immediately below.
      const webview = document.createElement('webview') as BrowserWebviewElement
      Object.defineProperty(webview, 'getWebContentsId', {
        configurable: true,
        value: vi.fn(() => {
          if (webview.dataset.attached !== 'true') {
            throw new Error('guest not attached')
          }
          const current = Number(webview.dataset.webContentsId)
          if (Number.isInteger(current) && current > 0) {
            return current
          }
          const webContentsId = ++nextId
          webview.dataset.webContentsId = String(webContentsId)
          return webContentsId
        })
      })
      webviews.push(webview)
      return webview
    }
  })
  return { registry, webviews }
}

afterEach(() => {
  clearBrowserGuestMetadata()
  browserClientPageMetadataRevisions.clear()
  document.body.innerHTML = ''
  vi.useRealTimers()
})

it('waits for the bootstrap finish and subsequent stop before granting creation readiness', async () => {
  const { registry, webviews } = createRig()
  const mounting = registry.mountPage(PAGE)
  const webview = webviews[0]!
  webview.dataset.attached = 'true'
  webview.dispatchEvent(new Event('did-attach'))
  webview.dispatchEvent(new Event('dom-ready'))
  webview.dispatchEvent(new Event('did-stop-loading'))
  let available = false
  void mounting.then(() => {
    available = true
  })
  await Promise.resolve()
  expect(available).toBe(false)
  webview.dispatchEvent(new Event('did-finish-load'))
  await Promise.resolve()
  expect(available).toBe(false)
  webview.dispatchEvent(new Event('did-stop-loading'))
  await expect(mounting).resolves.toEqual({ webContentsId: 41 })
  registry.dispose()
})

it('lets a native drag pass through a retained page even when no other guest is open', () => {
  const { registry } = createRig()
  void registry.mountPage(PAGE).catch(() => {})
  window.dispatchEvent(new Event('dragstart'))
  expect(isWebviewDragPassthroughActive()).toBe(true)
  window.dispatchEvent(new Event('dragend'))
  expect(isWebviewDragPassthroughActive()).toBe(false)
  registry.dispose()
})

async function mountAndPublish(
  registry: BrowserClientPageRetainedRegistry,
  webviews: BrowserWebviewElement[],
  pageHostGeneration: number,
  reports: number
): Promise<number[]> {
  const mounting = registry.mountPage({ ...PAGE, pageHostGeneration })
  const webview = webviews.at(-1)!
  webview.dataset.attached = 'true'
  webview.dispatchEvent(new Event('did-finish-load'))
  webview.dispatchEvent(new Event('did-stop-loading'))
  await mounting
  const container = document.createElement('div')
  document.body.append(container)
  const attachment = registry.attachPage(
    { browserPageId: PAGE.browserPageId, pageHostGeneration },
    container
  )
  const revisions = Array.from({ length: reports }, () => attachment.nextMetadataRevision())
  attachment.detach()
  return revisions
}

it('continues metadata revisions when main re-parks a page this window never freed and remakes it', async () => {
  const { registry, webviews } = createRig()
  expect(await mountAndPublish(registry, webviews, 7, 3)).toEqual([1, 2, 3])

  // A failed reopen: main retires the guest and later remakes the same page generation.
  registry.retirePage(PAGE)
  webviews.at(-1)!.dispatchEvent(new Event('destroyed'))

  expect(await mountAndPublish(registry, webviews, 7, 1)).toEqual([4])
  registry.dispose()
})

it('starts a newer page generation from its own revision count', async () => {
  const { registry, webviews } = createRig()
  expect(await mountAndPublish(registry, webviews, 7, 2)).toEqual([1, 2])
  registry.retirePage(PAGE)
  webviews.at(-1)!.dispatchEvent(new Event('destroyed'))

  expect(await mountAndPublish(registry, webviews, 8, 1)).toEqual([1])
  registry.dispose()
})

it('reports the retiring guest id from retirePage so main can confirm destruction', async () => {
  const { registry, webviews } = createRig()
  expect(registry.retirePage(PAGE)).toEqual({ status: 'absent' })

  // A mounting page that never attached a guest releases immediately as absent.
  const unattachedMount = registry.mountPage({ ...PAGE, browserPageId: 'page-b' })
  expect(registry.retirePage({ ...PAGE, browserPageId: 'page-b' })).toEqual({ status: 'absent' })
  await expect(unattachedMount).rejects.toThrow('browser_client_page_renderer_page_retired')

  // An attaching guest reports its webContentsId before DOM removal clears the binding.
  const retiringMount = registry.mountPage({ ...PAGE, browserPageId: 'page-c' })
  const retiringWebview = webviews.at(-1)!
  retiringWebview.dataset.attached = 'true'
  retiringWebview.dispatchEvent(new Event('did-attach'))
  const observation = registry.retirePage({ ...PAGE, browserPageId: 'page-c' })
  expect(observation).toEqual({ status: 'retiring', webContentsId: expect.any(Number) })
  await expect(retiringMount).rejects.toThrow('browser_client_page_renderer_page_retired')
  // Retry before destruction still names the same guest; after destruction it is absent.
  expect(registry.retirePage({ ...PAGE, browserPageId: 'page-c' })).toEqual(observation)
  retiringWebview.dispatchEvent(new Event('destroyed'))
  expect(registry.retirePage({ ...PAGE, browserPageId: 'page-c' })).toEqual({ status: 'absent' })

  // An attach timeout must still report the guest it captured at did-attach time.
  const { registry: timedRegistry, webviews: timedWebviews } = createRig({
    attachTimeoutMs: 5
  })
  const timedMount = timedRegistry.mountPage(PAGE)
  timedWebviews.at(-1)!.dataset.attached = 'true'
  timedWebviews.at(-1)!.dispatchEvent(new Event('did-attach'))
  await expect(timedMount).rejects.toThrow('browser_client_page_renderer_attach_timeout')
  expect(timedRegistry.retirePage(PAGE)).toEqual({
    status: 'retiring',
    webContentsId: expect.any(Number)
  })
  timedRegistry.dispose()

  // An attached guest whose id cannot be read is reported as unknown, fail-closed.
  const unknownMount = registry.mountPage({ ...PAGE, browserPageId: 'page-d' })
  webviews.at(-1)!.dispatchEvent(new Event('did-attach'))
  expect(registry.retirePage({ ...PAGE, browserPageId: 'page-d' })).toEqual({ status: 'unknown' })
  await expect(unknownMount).rejects.toThrow('browser_client_page_renderer_page_retired')

  registry.dispose()
})
