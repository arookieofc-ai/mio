import { isRemovedRuntimeHostId } from '../../../host-catalog/removed-runtime-host-rows'
import type { AppState } from '../../../types'
import type {
  BrowserCookieImportResult,
  BrowserPage,
  BrowserSessionProfile
} from '../../../../../../shared/browser/workspaces/browser-workspace-types'
import {
  getSettingsFocusedExecutionHostId,
  LOCAL_EXECUTION_HOST_ID,
  parseExecutionHostId,
  toRuntimeExecutionHostId,
  type ExecutionHostId
} from '../../../../../../shared/execution-host/execution-host'
import type {
  BrowserSlice,
  BrowserCookieImportExecutionResult,
  RemoteBrowserPageHandle
} from '../browser-slice-contract'
import { getExecutionHostIdForWorktree } from '@/lib/workspace/ownership/worktree-runtime-owner'

/** Seed restored handles only for client-hosted pages, without dead lease placement generations. Server-hosted pages may vanish during runtime restart; leaving their handle absent recreates the saved URL instead of adopting a missing page and deleting the row. First snapshot supplies live placement. */
export function buildRestoredRemoteBrowserPageHandles(
  browserPagesByWorkspace: Record<string, BrowserPage[]>
): Record<string, RemoteBrowserPageHandle> {
  const handles: Record<string, RemoteBrowserPageHandle> = {}
  for (const pages of Object.values(browserPagesByWorkspace)) {
    for (const page of pages) {
      if (
        !page.browserRuntimeEnvironmentId ||
        !page.remoteBrowserPageId ||
        !page.remoteBrowserPageClientHosted
      ) {
        continue
      }
      handles[page.id] = {
        environmentId: page.browserRuntimeEnvironmentId,
        remotePageId: page.remoteBrowserPageId,
        restoredFromSession: true,
        restoredClientHosted: true,
        ...(page.remoteBrowserPagePlacedHere ? { placedHere: true as const } : {})
      }
    }
  }
  return handles
}

/** Staged/restored client-hosted rows must mount local guests before placement confirmation, never streamed panes. */
export function isClientHostedBrowserPageHandle(handle: RemoteBrowserPageHandle): boolean {
  return (
    handle.placement?.kind === 'client' ||
    (handle.staged === true && handle.stagedClientHosted === true) ||
    handle.restoredClientHosted === true
  )
}

export function retainCookieImportExecutionHost(
  result: BrowserCookieImportResult,
  executionHostId: ExecutionHostId,
  executionHostLabel: string,
  executionMachine: 'client' | 'remote'
): BrowserCookieImportExecutionResult {
  return {
    ...result,
    executionHostId,
    executionHostLabel,
    executionMachine,
    // An SSH host's import (from Settings) lands in that host's jar, like its page's import.
    executionRemoteEnvironment: (parseExecutionHostId(executionHostId)?.kind ?? 'local') !== 'local'
  }
}

export function getBrowserSettingsHostId(
  state: Pick<AppState, 'browserSessionHostIdOverride' | 'settings'>
): ExecutionHostId {
  return state.browserSessionHostIdOverride ?? getSettingsFocusedExecutionHostId(state.settings)
}

export function getBrowserSettingsRuntimeEnvironmentId(
  state: Pick<AppState, 'browserSessionHostIdOverride' | 'settings'>
): string | null {
  const parsed = parseExecutionHostId(getBrowserSettingsHostId(state))
  return parsed?.kind === 'runtime' ? parsed.environmentId : null
}

export function getBrowserSessionProfileHostId(
  state: AppState,
  worktreeId: string,
  browserRuntimeEnvironmentId: string | null | undefined
): ExecutionHostId {
  if (browserRuntimeEnvironmentId === null) {
    return LOCAL_EXECUTION_HOST_ID
  }
  if (browserRuntimeEnvironmentId !== undefined) {
    const runtimeEnvironmentId = browserRuntimeEnvironmentId.trim()
    return runtimeEnvironmentId
      ? toRuntimeExecutionHostId(runtimeEnvironmentId)
      : LOCAL_EXECUTION_HOST_ID
  }
  return getExecutionHostIdForWorktree(state, worktreeId)
}

export function isLocalBrowserPageOwner(
  state: AppState,
  worktreeId: string,
  browserRuntimeEnvironmentId: string | null | undefined
): boolean {
  return (
    parseExecutionHostId(
      getBrowserSessionProfileHostId(state, worktreeId, browserRuntimeEnvironmentId)
    )?.kind !== 'runtime'
  )
}

export function profileListByHostUpdate(
  state: Pick<
    AppState,
    'browserSessionHostIdOverride' | 'browserSessionProfilesByHostId' | 'settings'
  >,
  profiles: BrowserSessionProfile[],
  hostId: ExecutionHostId = getBrowserSettingsHostId(state)
): Partial<BrowserSlice> {
  return {
    ...(getBrowserSettingsHostId(state) === hostId ? { browserSessionProfiles: profiles } : {}),
    browserSessionProfilesByHostId: {
      ...state.browserSessionProfilesByHostId,
      [hostId]: profiles
    }
  }
}

export function getBrowserProfilesForHost(
  state: AppState,
  hostId: ExecutionHostId
): BrowserSessionProfile[] {
  return (
    state.browserSessionProfilesByHostId[hostId] ??
    (getBrowserSettingsHostId(state) === hostId ? state.browserSessionProfiles : [])
  )
}

/** The host whose browser profiles a host's pages use: only paired runtimes keep their own; every other host renders on this desktop's. */
export function getBrowserProfileHostId(hostId: ExecutionHostId): ExecutionHostId {
  return parseExecutionHostId(hostId)?.kind === 'runtime' ? hostId : LOCAL_EXECUTION_HOST_ID
}

/** The host's chosen default profile for new tabs, or null for Default. */
export function getDefaultBrowserProfileForHost(
  state: Pick<AppState, 'settings'>,
  hostId: ExecutionHostId
): string | null {
  const profileId =
    state.settings?.browserDefaultProfileIdByHostId?.[getBrowserProfileHostId(hostId)]
  return typeof profileId === 'string' ? profileId : null
}

const SYNCED_HOSTS_KEY = 'mio.browserDefaultProfileSyncedHosts'
let defaultProfileWrites: Promise<void> = Promise.resolve()
let syncedDefaultProfileHosts: Set<ExecutionHostId> | null = null
const defaultProfileEpochByHost = new Map<ExecutionHostId, number>()
const saveSyncedHosts = (hosts: Set<ExecutionHostId>): void => {
  try {
    window.localStorage?.setItem(SYNCED_HOSTS_KEY, JSON.stringify([...hosts]))
  } catch {}
}
function syncedHosts(): Set<ExecutionHostId> {
  if (!syncedDefaultProfileHosts) {
    let raw: unknown
    try {
      raw = JSON.parse(window.localStorage?.getItem(SYNCED_HOSTS_KEY) ?? '[]')
    } catch {}
    const parsed = Array.isArray(raw)
      ? raw.map((e) => (typeof e === 'string' ? parseExecutionHostId(e)?.id : undefined))
      : []
    syncedDefaultProfileHosts = new Set(parsed.filter((id): id is ExecutionHostId => Boolean(id)))
  }
  return syncedDefaultProfileHosts
}
export const hasSyncedDefaultBrowserProfile = (id: ExecutionHostId): boolean =>
  syncedHosts().has(id)
export const setDefaultBrowserProfileSynced = (id: ExecutionHostId, synced: boolean): void => {
  const hosts = syncedHosts()
  if (hosts.has(id) === synced) {
    return
  }
  if (synced) {
    hosts.add(id)
  } else {
    hosts.delete(id)
  }
  saveSyncedHosts(hosts)
}
export const getDefaultBrowserProfileEpoch = (id: ExecutionHostId): number =>
  defaultProfileEpochByHost.get(id) ?? 0
export const bumpDefaultBrowserProfileEpoch = (id: ExecutionHostId): number => {
  const next = getDefaultBrowserProfileEpoch(id) + 1
  defaultProfileEpochByHost.set(id, next)
  return next
}
export const forgetRemovedDefaultBrowserProfileHosts = (removed: ReadonlySet<string>): void => {
  if (removed.size === 0) {
    return
  }
  const hosts = syncedHosts()
  const prev = hosts.size
  hosts.forEach((id) => isRemovedRuntimeHostId(id, removed) && hosts.delete(id))
  if (hosts.size !== prev) {
    saveSyncedHosts(hosts)
  }
  defaultProfileEpochByHost.forEach(
    (_, id) => isRemovedRuntimeHostId(id, removed) && defaultProfileEpochByHost.delete(id)
  )
}

/** Rewrites one host's default pick (null = Default) from the latest saved map. */
export function updateDefaultBrowserProfileForHost(
  getState: () => Pick<AppState, 'settings' | 'updateSettings'>,
  hostId: ExecutionHostId,
  next: (current: string | null) => string | null
): Promise<void> {
  // Why: each write replaces the whole map, so it reads the map only after the previous write lands.
  defaultProfileWrites = defaultProfileWrites
    .catch(() => {})
    .then(() => {
      const state = getState()
      if (!state.settings) {
        return
      }
      const { [hostId]: current = null, ...otherHosts } =
        state.settings.browserDefaultProfileIdByHostId ?? {}
      const profileId = next(current)
      if (profileId === current) {
        return
      }
      return state.updateSettings({
        browserDefaultProfileIdByHostId: profileId
          ? { ...otherHosts, [hostId]: profileId }
          : otherHosts
      })
    })
  return defaultProfileWrites
}

export function browserImportStateForHostUpdate(
  state: AppState,
  hostId: ExecutionHostId,
  browserSessionImportState: BrowserSlice['browserSessionImportState']
): Partial<BrowserSlice> {
  return getBrowserSettingsHostId(state) === hostId ? { browserSessionImportState } : state
}

export function getFallbackTabTypeForWorktree(
  worktreeId: string,
  openFiles: AppState['openFiles'] | ReadonlySet<string>,
  terminalTabsByWorktree: AppState['tabsByWorktree'],
  browserTabsByWorktree?: AppState['browserTabsByWorktree']
): AppState['activeTabType'] {
  const hasEditor = Array.isArray(openFiles)
    ? openFiles.some((file) => file.worktreeId === worktreeId)
    : openFiles.has(worktreeId)
  if (hasEditor) {
    return 'editor'
  }
  if ((browserTabsByWorktree?.[worktreeId] ?? []).length > 0) {
    return 'browser'
  }
  if ((terminalTabsByWorktree[worktreeId] ?? []).length > 0) {
    return 'terminal'
  }
  return 'terminal'
}
