import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import type { StateCreator } from 'zustand'
import type { AppState } from '../types'
import { withoutWslMovedLocalRows } from './wsl-moved-local-session-rows'
import { movedProjectForKey } from './wsl-moved-projects'

type AppStoreGet = Parameters<StateCreator<AppState>>[1]

let startupHydrated = false
let resolveStartupHydrated: (() => void) | null = null
const startupHydratedPromise = new Promise<void>((resolve) => {
  resolveStartupHydrated = resolve
})

export function markStartupSessionHydrated(): void {
  if (startupHydrated) {
    return
  }
  startupHydrated = true
  resolveStartupHydrated?.()
  resolveStartupHydrated = null
}

export function startupSessionHydrated(): Promise<void> {
  return startupHydrated ? Promise.resolve() : startupHydratedPromise
}

export async function showKeptWslMovedChats(get: AppStoreGet): Promise<void> {
  const session = withoutWslMovedLocalRows(
    await window.api.session.get(LOCAL_EXECUTION_HOST_ID),
    get().wslMovedProjects
  )
  const { wslMovedProjects, unifiedTabsByWorktree, hydrateTabsSession } = get()
  const keys = Object.entries(session.unifiedTabs ?? {}).flatMap(([key, tabs]) =>
    tabs.length > 0 &&
    movedProjectForKey(wslMovedProjects, key)?.kind === 'repo' &&
    !unifiedTabsByWorktree[key]?.length
      ? [key]
      : []
  )
  if (keys.length > 0) {
    hydrateTabsSession(session, { replaceWorkspaceKeys: keys, wslMovedChatWorkspaceKeys: keys })
  }
}
