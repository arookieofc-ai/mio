import { randomUUID } from 'node:crypto'
import { BrowserError } from '../../../browser/browser-error'
import { activeRpcBrowserPagePicker } from '../../../browser/agent-browser/session-routing/person-pick-hold'
import { retireFailedBrowserClientPagePublication } from './browser-client-page-close'
import '../../../browser/network/execution-routes/browser-network-execution-route'
import { browserNetworkExecutionHostKey } from '../../../../shared/browser/client-hosting/browser-network-execution-host'
import type { RuntimeNavigationTarget } from '../../../../shared/remote-runtime/session-graph/runtime-navigation'
import type { BrowserHostLease } from '../../browser-host/leases/browser-host-lease-records'
import {
  publishCreatedBrowserSessionTab,
  resolveBrowserTabCreateFocus
} from '../tabs/browser-tab-create-publication'
import {
  createRuntimeBrowserClientPage,
  navigateRuntimeBrowserClientPage
} from './runtime-browser-client-page-creation'
import type { RuntimeBrowserCommandHost } from '../commands/browser-command-contracts'
import { acquirePairedPageHost } from './browser-client-page-host-selection'

// Engine-free Node hosts also place pages on paired desktops.
export type BrowserClientPageOpeningHost = Pick<
  RuntimeBrowserCommandHost,
  | 'getAgentBrowserBridge'
  | 'resolveBrowserWorkspace'
  | 'resolveBrowserNetworkExecutionHost'
  | 'getBrowserHostLeaseRegistry'
  | 'getBrowserHostRequestRegistry'
  | 'getPairedDeviceName'
  | 'getRuntimeBrowserPageRegistry'
  | 'markHeadlessBrowserSessionTabActive'
  | 'notifyHeadlessBrowserSessionTabsChanged'
  | 'retireRuntimeOwnedBrowserSessionTab'
>

type ResolvedWorkspace = Awaited<ReturnType<RuntimeBrowserCommandHost['resolveBrowserWorkspace']>>

export type BrowserClientPageCreateParams = {
  url?: string
  page?: string
  activate?: boolean
  navigation?: RuntimeNavigationTarget
  targetGroupId?: string
  placement: { kind: 'client'; browserHostClientId: string }
}

export type BrowserClientPageCaller = {
  pairedDeviceId?: string
  clientKind?: 'mobile' | 'runtime'
  signal?: AbortSignal
}

export const DEFAULT_BROWSER_PROFILE_ID = 'default'

export {
  BROWSER_HOST_UNAVAILABLE_MESSAGE,
  canPlacePairedPage,
  hasPairedPageHost
} from './browser-client-page-host-selection'

export async function createBrowserClientPage(
  host: BrowserClientPageOpeningHost,
  params: BrowserClientPageCreateParams,
  context: {
    worktree: ResolvedWorkspace | undefined
    browserProfileId: string
    caller: BrowserClientPageCaller | undefined
  }
): Promise<{ browserPageId: string }> {
  const { worktree, browserProfileId, caller } = context
  if (!caller?.pairedDeviceId) {
    throw new BrowserError(
      'forbidden',
      'Client-hosted browser pages require an authenticated paired runtime.'
    )
  }
  if (!worktree) {
    throw new BrowserError(
      'invalid_argument',
      'Client-hosted browser pages require an explicit workspace.'
    )
  }
  const url = params.url ?? 'about:blank'
  // Read now: the commit runs when the desktop answers, outside this call.
  const picker = activeRpcBrowserPagePicker()
  const focus = resolveBrowserTabCreateFocus({
    activate: params.activate,
    navigation: params.navigation,
    clientKind: caller.clientKind
  })
  const browserPageId = params.page ?? randomUUID()
  const executionHost = await host.resolveBrowserNetworkExecutionHost(worktree)
  const authority = host.getBrowserHostLeaseRegistry()
  const pages = host.getRuntimeBrowserPageRegistry()
  if (pages.getPage(browserPageId)) {
    throw new Error('browser_page_replacement_requires_retirement')
  }
  let publication: Promise<void> | undefined
  const created = await createRuntimeBrowserClientPage(authority, {
    browserPageId,
    browserHostClientId: params.placement.browserHostClientId,
    pairedDeviceId: caller.pairedDeviceId,
    browserProfileId,
    executionHost,
    workspaceId: worktree.id,
    signal: caller.signal,
    committed: (placement) => {
      try {
        pages.publishClientPage(
          {
            browserPageId,
            workspaceId: worktree.id,
            browserProfileId,
            executionHostKey: browserNetworkExecutionHostKey(executionHost),
            placement: placement,
            pairedDeviceId: caller.pairedDeviceId,
            url: 'about:blank',
            loading: url !== 'about:blank',
            active: focus.startsActive
          },
          picker
        )
        publication = publishCreatedBrowserSessionTab(host, {
          placementKind: 'client',
          browserPageId,
          worktreeId: worktree.id,
          focus,
          clientNavigationId: caller.pairedDeviceId,
          targetGroupId: params.targetGroupId
        })
      } catch (error) {
        if (pages.retirePage(browserPageId, placement)) {
          host.retireRuntimeOwnedBrowserSessionTab?.(worktree.id, browserPageId)
        }
        throw error
      }
    }
  })
  try {
    await publication
  } catch (error) {
    await retireFailedBrowserClientPagePublication(host, browserPageId, created.placement)
    throw error
  }
  if (url !== 'about:blank') {
    try {
      await navigateRuntimeBrowserClientPage(authority, {
        browserPageId,
        placement: created.placement,
        url
      })
      pages.updatePage(browserPageId, created.placement, { url, loading: false })
    } catch {
      pages.updatePage(browserPageId, created.placement, { loading: false })
    }
    host.notifyHeadlessBrowserSessionTabsChanged?.(worktree.id)
  }
  return { browserPageId }
}

export function openBrowserUrlOnClient(
  host: BrowserClientPageOpeningHost,
  params: { url: string; worktree: string },
  signal?: AbortSignal,
  browserProfileId: string = DEFAULT_BROWSER_PROFILE_ID
): Promise<{ browserPageId: string }> {
  assertClientOpenableUrl(params.url)
  return createBrowserPageOnPairedHost(
    host,
    { url: params.url, worktree: params.worktree, activate: true, navigation: 'caller' },
    browserProfileId,
    undefined,
    signal
  )
}

export function assertClientOpenableUrl(url: string): void {
  const protocol = new URL(url).protocol
  if (protocol !== 'http:' && protocol !== 'https:') {
    throw new BrowserError('invalid_argument', 'Only http(s) URLs can be opened on the client.')
  }
}

export async function createBrowserPageOnPairedHost(
  host: BrowserClientPageOpeningHost,
  params: Omit<BrowserClientPageCreateParams, 'placement'> & { worktree?: string },
  browserProfileId: string,
  /** The server's own browser, used when no paired desktop takes the page. */
  fallback?: () => Promise<{ browserPageId: string }>,
  signal?: AbortSignal
): Promise<{ browserPageId: string }> {
  const { worktree: selector, ...rest } = params
  const worktree = selector ? await host.resolveBrowserWorkspace(selector) : undefined
  let lease: BrowserHostLease
  try {
    // With a fallback, ask a desktop even while it hosts: its own setting decides, and a sleeping one times out.
    lease = await acquirePairedPageHost(host, worktree?.id, fallback !== undefined)
  } catch (error) {
    if (fallback && error instanceof BrowserError && error.code === 'browser_host_unavailable') {
      return fallback()
    }
    throw error
  }
  return createBrowserClientPage(
    host,
    { ...rest, placement: { kind: 'client', browserHostClientId: lease.browserHostClientId } },
    {
      worktree,
      browserProfileId,
      caller: { pairedDeviceId: lease.pairedDeviceId, clientKind: 'runtime', signal }
    }
  )
}
