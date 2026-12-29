import type { WslMovedProject } from '../../../../shared/wsl-move/wsl-moved-project'
import { isWebClientLocation } from '../../app-shell/platform/web-client-location'
import type { StateCreator } from 'zustand'
import type { AppState } from '../types'

type AppStoreSet = Parameters<StateCreator<AppState>>[0]
type AppStoreGet = Parameters<StateCreator<AppState>>[1]

const QUICK_RETRY_DELAYS_MS = [250, 1_000]
const LATER_RETRY_DELAY_MS = 5_000

let stopRetrying: (() => void) | null = null

export async function fetchWslMovedProjects(
  set: AppStoreSet,
  get: AppStoreGet,
  options?: { beforeSessionRead?: boolean }
): Promise<void> {
  const list = window.api?.repos?.listWslMoved
  if (typeof list !== 'function') {
    return
  }
  try {
    const projects = await readWithQuickRetries(list)
    if (!stopRetrying || options?.beforeSessionRead) {
      publish(projects, set, get)
      stopRetrying?.()
      stopRetrying = null
      return
    }
    const { showKeptWslMovedChats, startupSessionHydrated } =
      await import('./wsl-moved-kept-chats-restore')
    await startupSessionHydrated()
    publish(await readWithQuickRetries(list), set, get)
    await showKeptWslMovedChats(get)
    stopRetrying?.()
    stopRetrying = null
  } catch (error) {
    console.warn('[wsl-move] Could not list moved projects or show their chats:', error)
    stopRetrying ??= retryLater(() => void get().fetchWslMovedProjects())
  }
}

function publish(projects: WslMovedProject[], set: AppStoreSet, get: AppStoreGet): void {
  set((state) =>
    sameWslMovedProjects(state.wslMovedProjects, projects) ? state : { wslMovedProjects: projects }
  )
  if (!isWebClientLocation()) {
    get().retainHiddenWslMovedProjects(projects)
  }
}

function sameWslMovedProjects(
  left: readonly WslMovedProject[],
  right: readonly WslMovedProject[]
): boolean {
  return (
    left.length === right.length &&
    left.every((project, index) => {
      const other = right[index]
      return (
        project.kind === other.kind &&
        project.id === other.id &&
        project.displayName === other.displayName &&
        project.path === other.path &&
        project.distro === other.distro
      )
    })
  )
}

async function readWithQuickRetries(
  list: () => Promise<WslMovedProject[]>
): Promise<WslMovedProject[]> {
  for (const delay of QUICK_RETRY_DELAYS_MS) {
    try {
      return await list()
    } catch {
      await new Promise((resolve) => setTimeout(resolve, delay))
    }
  }
  return list()
}

function retryLater(retry: () => void): () => void {
  const timer = setTimeout(retry, LATER_RETRY_DELAY_MS)
  window.addEventListener('focus', retry)
  return () => {
    clearTimeout(timer)
    window.removeEventListener('focus', retry)
  }
}
