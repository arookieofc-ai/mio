import { isPairedWebClientWindow } from '@/app-shell/chrome/desktop-window-chrome'
import { selectBotsEnabled } from '@/lib/bot-feature-policy'
import type { AppState } from '@/store/types'
import type { GlobalSettings } from '../../../../shared/settings/global-settings-types'

export const SIDEBAR_SECTIONS_ID = 'sidebar-sections'

export type SidebarSection = 'projects' | 'bots' | 'threads'

export function sidebarSectionVisibility(settings: GlobalSettings | null, botsEnabled: boolean) {
  const bots = botsEnabled && settings?.showBotsSection !== false
  const threads = settings?.showThreadsSection === true
  const projects = settings?.showProjectsSection !== false || (!bots && !threads)
  return { projects, bots, threads }
}

export function selectProjectsListed(
  state: Pick<AppState, 'settings' | 'mioProfileAuthStatus'>
): boolean {
  return (
    isPairedWebClientWindow() ||
    sidebarSectionVisibility(state.settings, selectBotsEnabled(state)).projects
  )
}

export function selectBotsListed(
  state: Pick<AppState, 'settings' | 'mioProfileAuthStatus'>
): boolean {
  const enabled = selectBotsEnabled(state)
  return isPairedWebClientWindow()
    ? enabled
    : sidebarSectionVisibility(state.settings, enabled).bots
}

/** Which sections the main sidebar lists, given the body and which section is folded. */
export function sidebarSectionLayout(
  settings: GlobalSettings | null,
  botsEnabled: boolean,
  opts: { sidebarBody: string; standaloneBots: boolean; projectsFolded: boolean }
) {
  const mainList = opts.sidebarBody !== 'agents' && !opts.standaloneBots
  const visible = sidebarSectionVisibility(settings, botsEnabled)
  const botsShown = mainList && visible.bots
  const history = opts.sidebarBody === 'history'
  const projectsHidden = mainList && !visible.projects && !history
  const threadsInProjects = history || (opts.sidebarBody === 'sessions' && visible.projects)
  const threadsShown = mainList && visible.threads && !threadsInProjects
  return {
    visible,
    botsShown,
    projectsHidden,
    threadsShown,
    botsOnly: projectsHidden && botsShown && !threadsShown,
    projectsCollapsed: projectsHidden || (botsShown && opts.projectsFolded),
    threadsStandalone: projectsHidden && !botsShown
  }
}
