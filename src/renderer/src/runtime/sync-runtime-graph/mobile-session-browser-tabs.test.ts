import { describe, expect, it } from 'vitest'
import type {
  BrowserPage,
  BrowserWorkspace
} from '../../../../shared/browser/workspaces/browser-workspace-types'
import { buildMobileBrowserTab } from './mobile-session-browser-tabs'
import type { MobileSessionWorktreeInputs } from './types'

const EXT_URL = 'chrome-extension://eiaeiblijfjekdanodkjadfinkhbfgcd/vault.html?account=work'
const EXT_ICON = 'data:image/png;base64,EXTENSION_ICON'

function inputs(overrides: Partial<MobileSessionWorktreeInputs> = {}): MobileSessionWorktreeInputs {
  return {
    hostTabIds: new Map(),
    worktreeId: 'wt-1',
    worktreeInstanceId: undefined,
    terminalTabs: [],
    browserWorkspaces: [],
    browserRuntimeEnvironmentId: null,
    unifiedTabs: [],
    groups: [],
    tabBarOrder: undefined,
    activeGroupId: null,
    tabGroupLayout: undefined,
    openFilesById: undefined,
    openFileIds: [],
    terminalLayoutByTabId: new Map(),
    paneTitlesByTabId: new Map(),
    launchDraftByPaneKey: new Map(),
    editorDraftVersionByFileId: new Map(),
    activeEditorFileId: null,
    activeEditorTabType: null,
    activeTerminalTabId: null,
    generatedTitlesEnabled: false,
    terminalTheme: undefined,
    mountedSurfaceCaptureByTabId: new Map(),
    pagesByBrowserWorkspaceId: new Map(),
    certificateFailureByBrowserPageId: new Map(),
    audibleBrowserPageIds: new Map(),
    audioMutedBrowserWorkspaceIds: new Map(),
    activeBrowserWorkspaceId: 'ws-ext',
    ...overrides
  }
}

function workspace(overrides: Partial<BrowserWorkspace> = {}): BrowserWorkspace {
  return {
    id: 'ws-ext',
    worktreeId: 'wt-1',
    activePageId: 'page-ext',
    url: EXT_URL,
    title: '1Password — Work Vault',
    loading: false,
    faviconUrl: EXT_ICON,
    canGoBack: false,
    canGoForward: false,
    loadError: null,
    createdAt: 1,
    ...overrides
  }
}

function page(overrides: Partial<BrowserPage> = {}): BrowserPage {
  return {
    id: 'page-ext',
    workspaceId: 'ws-ext',
    worktreeId: 'wt-1',
    url: EXT_URL,
    title: '1Password — Work Vault',
    loading: false,
    faviconUrl: EXT_ICON,
    canGoBack: false,
    canGoForward: false,
    loadError: { code: -6, description: 'ERR_FILE_NOT_FOUND', validatedUrl: EXT_URL },
    createdAt: 1,
    browserRuntimeEnvironmentId: 'env-remote',
    ...overrides
  }
}

describe('buildMobileBrowserTab extension isolation', () => {
  it('hides an extension page URL, title, icon, and failure detail from the mobile snapshot', () => {
    const tab = buildMobileBrowserTab(
      inputs({
        pagesByBrowserWorkspaceId: new Map([['ws-ext', [page()]]]),
        certificateFailureByBrowserPageId: new Map([
          [
            'page-ext',
            {
              challengeId: 'challenge-1',
              browserPageId: 'page-ext',
              errorCode: null,
              error: 'ERR_CERT_AUTHORITY_INVALID',
              origin: EXT_URL,
              displayHost: 'eiaeiblijfjekdanodkjadfinkhbfgcd',
              canProceed: false,
              observedAt: 1
            }
          ]
        ])
      }),
      workspace()
    )

    expect(tab).toMatchObject({
      url: 'about:blank',
      title: '',
      faviconUrl: null,
      loadError: {
        code: -6,
        description: 'ERR_FILE_NOT_FOUND',
        validatedUrl: 'about:blank'
      },
      certificateFailure: null
    })
    expect(tab.browserPageId).toBe('page-ext')
    expect(JSON.stringify(tab)).not.toContain('chrome-extension:')
    expect(JSON.stringify(tab)).not.toContain('eiaeiblijfjekdanodkjadfinkhbfgcd')
  })

  it('hides the mirrored workspace fallback when the active page is missing', () => {
    const tab = buildMobileBrowserTab(
      inputs({ pagesByBrowserWorkspaceId: new Map() }),
      workspace({
        loadError: { code: -6, description: 'ERR_FILE_NOT_FOUND', validatedUrl: EXT_URL }
      })
    )

    expect(tab).toMatchObject({
      url: 'about:blank',
      title: '',
      faviconUrl: null,
      loadError: { validatedUrl: 'about:blank' }
    })
    expect(JSON.stringify(tab)).not.toContain('chrome-extension:')
    expect(JSON.stringify(tab)).not.toContain('EXTENSION_ICON')
  })

  it('keeps normal web page metadata intact', () => {
    const webUrl = 'https://example.com/docs'
    const tab = buildMobileBrowserTab(
      inputs({
        pagesByBrowserWorkspaceId: new Map([
          [
            'ws-ext',
            [
              page({
                url: webUrl,
                title: 'Example Docs',
                faviconUrl: 'https://example.com/favicon.ico',
                loadError: null
              })
            ]
          ]
        ])
      }),
      workspace({
        url: webUrl,
        title: 'Example Docs',
        faviconUrl: 'https://example.com/favicon.ico',
        loadError: null
      })
    )

    expect(tab).toMatchObject({
      url: webUrl,
      title: 'Example Docs',
      faviconUrl: 'https://example.com/favicon.ico',
      loadError: null
    })
  })
})
