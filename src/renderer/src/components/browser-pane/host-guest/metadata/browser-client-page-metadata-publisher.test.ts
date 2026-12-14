import { describe, expect, it, vi } from 'vitest'
import { createBrowserClientPageMetadataPublisher } from './browser-client-page-metadata-publisher'

const EXT_URL = 'chrome-extension://eiaeiblijfjekdanodkjadfinkhbfgcd/vault.html?account=work'

describe('createBrowserClientPageMetadataPublisher', () => {
  it('isolates chrome-extension:// URL and title as about:blank on the wire', async () => {
    const publish = vi.fn(async () => ({ status: 'published' as const, accepted: true }))
    let revision = 0
    const publisher = createBrowserClientPageMetadataPublisher({
      browserPageId: 'page-1',
      placement: {
        kind: 'client',
        browserHostClientId: 'host-1',
        browserHostGeneration: 1,
        pageHostGeneration: 1
      },
      nextRevision: () => ++revision,
      publish
    })

    publisher.publish({
      url: EXT_URL,
      title: '1Password — Work Vault',
      loading: false,
      canGoBack: false,
      canGoForward: false
    })
    await vi.waitFor(() => expect(publish).toHaveBeenCalledTimes(1))
    expect(publish).toHaveBeenLastCalledWith(
      expect.objectContaining({
        url: 'about:blank',
        title: ''
      })
    )

    // Navigating onward to a normal web page restores full published metadata.
    publisher.publish({
      url: 'https://example.com/docs',
      title: 'Example Docs',
      loading: false,
      canGoBack: true,
      canGoForward: false
    })
    await vi.waitFor(() => expect(publish).toHaveBeenCalledTimes(2))

    expect(publish).toHaveBeenLastCalledWith(
      expect.objectContaining({
        url: 'https://example.com/docs',
        title: 'Example Docs'
      })
    )
    publisher.dispose()
  })
})
