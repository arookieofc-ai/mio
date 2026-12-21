import type { AppState } from '@/store/types'
import { useAppStore } from '@/store/index'
import type { Translate } from '@/i18n/use-translate'
import {
  shouldShowArtifactsButton,
  shouldShowAutomationsButton,
  shouldShowMobileButton,
  shouldShowSkillsButton
} from '@/components/sidebar/chrome/SidebarNav'
import { navigateFromRail } from './app-rail-navigation'
import { shouldShowPluginsRailPage } from './plugins-rail-page-visibility'
import { APP_RAIL_DESTINATION_IDS, type AppRailDestinationId } from './app-rail-layout'
import type { RailEntry } from './app-rail-entry-icons'

export { APP_RAIL_DESTINATION_IDS, type AppRailDestinationId } from './app-rail-layout'

// The same visibility preferences the list rows read.
const DESTINATION_VISIBLE: Record<
  AppRailDestinationId,
  (settings: AppState['settings']) => boolean
> = {
  agenda: (settings) => settings?.showAgendaButton !== false,
  tasks: (settings) => settings?.showTasksButton !== false,
  architecture: (settings) => settings?.showArchitectureButton !== false,
  automations: shouldShowAutomationsButton,
  artifacts: shouldShowArtifactsButton,
  skills: shouldShowSkillsButton,
  plugins: shouldShowPluginsRailPage,
  mobile: shouldShowMobileButton
}

// The settings Settings' "Show … button" switches write, so Customize persists through the same path.
const DESTINATION_SETTING: Record<
  AppRailDestinationId,
  | 'showAgendaButton'
  | 'showTasksButton'
  | 'showArchitectureButton'
  | 'showAutomationsButton'
  | 'showArtifactsButton'
  | 'showSkillsButton'
  | 'showPluginsButton'
  | 'showMobileButton'
> = {
  agenda: 'showAgendaButton',
  tasks: 'showTasksButton',
  architecture: 'showArchitectureButton',
  automations: 'showAutomationsButton',
  artifacts: 'showArtifactsButton',
  skills: 'showSkillsButton',
  plugins: 'showPluginsButton',
  mobile: 'showMobileButton'
}

/** Show or hide a rail page. Like Settings' switch, hiding the current page leaves it open; only the button goes. */
export function setRailDestinationShown(id: AppRailDestinationId, shown: boolean): void {
  void useAppStore.getState().updateSettings({ [DESTINATION_SETTING[id]]: shown })
}

const DESTINATION_OPEN: Record<AppRailDestinationId, (state: AppState) => void> = {
  agenda: (state) => state.openAgendaPage(),
  tasks: (state) => state.openTaskPage(),
  architecture: (state) => state.openArchitecturePage(),
  automations: (state) => state.openAutomationsPage(),
  artifacts: (state) => state.openArtifactsPage(),
  skills: (state) => state.openSkillsPage(),
  plugins: (state) => state.openPluginsPage(),
  mobile: (state) => state.openMobilePage()
}

function isRailDestinationId(value: string): value is AppRailDestinationId {
  return APP_RAIL_DESTINATION_IDS.some((id) => id === value)
}

/** Shown destinations in rail order, joined into one string so the subscription compares a primitive. */
export const selectShownRailDestinationsKey = (s: Pick<AppState, 'settings'>): string =>
  APP_RAIL_DESTINATION_IDS.filter((id) => DESTINATION_VISIBLE[id](s.settings)).join(',')

export function getRailEntryLabel(id: RailEntry, t: Translate): string {
  switch (id) {
    case 'workspaces':
      return t('appRail.workspaces', 'Workspaces')
    case 'chat':
      return t('appRail.chat', 'Chat')
    case 'agents':
      return t('dashboard.sidebar.dashboardLabel', 'Agent Dashboard')
    case 'workbench':
      return t('auto.components.sidebar.SidebarNav.workflow', 'Workflow')
    case 'architecture':
      return t('architecture.title', 'Project architecture')
    case 'bots':
      return t('bots.section.title', 'Bots')
    case 'agenda':
      return t('agenda.title', 'Today & Todos')
    case 'tasks':
      return t('auto.components.sidebar.SidebarNav.fee535205b', 'Tasks')
    case 'automations':
      return t('auto.components.sidebar.SidebarNav.f323383e9a', 'Automations')
    case 'artifacts':
      return t('auto.components.sidebar.SidebarNav.artifacts', 'Artifacts')
    case 'skills':
      return t('auto.components.sidebar.SidebarNav.skills', 'Skills')
    case 'plugins':
      return t('auto.components.settings.PluginsSettingsSection.title', 'Plugins')
    case 'mobile':
      return t('auto.components.sidebar.SidebarNav.1b5c41caee', 'Mio Mobile')
  }
}

export function shownRailDestinationsFromKey(key: string): AppRailDestinationId[] {
  const shown = key.split(',')
  return APP_RAIL_DESTINATION_IDS.filter((id) => shown.includes(id))
}

export const selectCurrentRailDestination = (s: AppState): AppRailDestinationId | null =>
  isRailDestinationId(s.activeView) ? s.activeView : null

/**
 * Open a rail destination. From Settings this runs only after its discard check approves, and Settings closes first so
 * the destination's own Close returns to the view before Settings rather than into Settings. An already-current
 * destination is left as it is: re-opening would reset its page state.
 */
export function activateRailDestination(id: AppRailDestinationId): void {
  navigateFromRail(() => {
    if (useAppStore.getState().activeView === 'settings') {
      useAppStore.getState().closeSettingsPage()
    }
    const state = useAppStore.getState()
    if (state.activeView === id) {
      return
    }
    DESTINATION_OPEN[id](state)
  })
}
