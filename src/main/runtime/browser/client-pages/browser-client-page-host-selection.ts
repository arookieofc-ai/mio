import { BrowserError } from '../../../browser/browser-error'
import { unresponsiveHostMessage } from './browser-client-page-refusal-copy'
import { BROWSER_CLIENT_AUTOMATION_HOST_CAPABILITY } from '../../../../shared/browser/client-hosting/browser-client-automation-protocol'
import {
  BROWSER_HOST_WEBVIEW_CAPABILITY,
  BrowserHostAmbiguousError
} from '../../browser-host/leases/browser-host-capability-selection'
import type { BrowserHostLease } from '../../browser-host/leases/browser-host-lease-records'
import { BrowserHostUnresponsiveError } from '../../browser-host/leases/browser-host-request-registry'
import type { BrowserHostLeaseRegistry } from '../../browser-host/leases/browser-host-lease-registry'
import type { BrowserClientPageOpeningHost } from './browser-client-page-opening'

export const BROWSER_HOST_UNAVAILABLE_MESSAGE =
  'No paired Mio desktop is hosting browser pages for this server. Keep an Mio desktop paired with this server connected, then retry. If it renders remote pages on the server, set Settings › Browser › Remote server workspaces to "This device". Older desktops host only after you open a browser tab in one of this server\'s workspaces.'

type PairedPageHostSource = Pick<
  BrowserClientPageOpeningHost,
  | 'getBrowserHostLeaseRegistry'
  | 'getBrowserHostRequestRegistry'
  | 'getPairedDeviceName'
  | 'getRuntimeBrowserPageRegistry'
>

export function hasPairedPageHost(
  host: Pick<BrowserClientPageOpeningHost, 'getBrowserHostLeaseRegistry'>
): boolean {
  try {
    selectPairedPageHost(host.getBrowserHostLeaseRegistry())
    return true
  } catch (error) {
    return isHostError(error, 'browser_host_ambiguous')
  }
}

export function canPlacePairedPage(
  host: Pick<
    BrowserClientPageOpeningHost,
    'getBrowserHostLeaseRegistry' | 'getBrowserHostRequestRegistry'
  >
): boolean {
  return hasPairedPageHost(host) || host.getBrowserHostRequestRegistry().hasVolunteer()
}

export async function acquirePairedPageHost(
  host: PairedPageHostSource,
  workspaceId: string | undefined,
  askDesktop: boolean
): Promise<BrowserHostLease> {
  const leases = host.getBrowserHostLeaseRegistry()
  if (!askDesktop) {
    try {
      return selectPairedPageHost(leases)
    } catch (error) {
      if (error instanceof BrowserHostAmbiguousError) {
        return chooseAmongHosts(host, error.browserHostClientIds, workspaceId)
      }
      if (!isHostError(error, 'browser_host_unavailable')) {
        throw error
      }
    }
  }
  try {
    const requested = await host.getBrowserHostRequestRegistry().request()
    const lease = selectPairedPageHost(leases, requested.browserHostClientId)
    if (lease.pairedDeviceId !== requested.pairedDeviceId) {
      throw new Error('browser_host_unavailable')
    }
    return lease
  } catch (error) {
    if (error instanceof BrowserHostUnresponsiveError) {
      const name = host.getPairedDeviceName?.(error.pairedDeviceId)
      throw new BrowserError('browser_host_unavailable', unresponsiveHostMessage(name))
    }
    if (isHostError(error, 'browser_host_unavailable')) {
      throw new BrowserError('browser_host_unavailable', BROWSER_HOST_UNAVAILABLE_MESSAGE)
    }
    throw error
  }
}

function chooseAmongHosts(
  host: PairedPageHostSource,
  browserHostClientIds: readonly string[],
  workspaceId: string | undefined
): BrowserHostLease {
  const leases = host.getBrowserHostLeaseRegistry()
  const showingWorkspace = new Set(
    host
      .getRuntimeBrowserPageRegistry()
      .listPages()
      .filter((page) => page.workspaceId === workspaceId)
      .map((page) => page.placement.browserHostClientId)
  )
  const [chosen] = browserHostClientIds
    .map((browserHostClientId) => selectPairedPageHost(leases, browserHostClientId))
    .toSorted(
      (a, b) =>
        Number(showingWorkspace.has(b.browserHostClientId)) -
          Number(showingWorkspace.has(a.browserHostClientId)) ||
        b.browserHostGeneration - a.browserHostGeneration
    )
  if (!chosen) {
    throw new Error('browser_host_unavailable')
  }
  return chosen
}

function selectPairedPageHost(
  leases: BrowserHostLeaseRegistry,
  browserHostClientId?: string
): BrowserHostLease {
  return leases.select(browserHostClientId, [
    BROWSER_HOST_WEBVIEW_CAPABILITY,
    BROWSER_CLIENT_AUTOMATION_HOST_CAPABILITY
  ])
}

function isHostError(error: unknown, code: string): boolean {
  return error instanceof Error && error.message === code
}
