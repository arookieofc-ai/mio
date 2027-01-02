import type { UISlice, UISliceGet, UISliceSet } from './ui-slice-contract'
import {
  rewindHistoryIndexPastView,
  type WorktreeNavHistorySimpleViewEntry
} from './workspace-navigation-history'
import { isAutomationsHistoryEntry } from './automations-page-location'
import { appendAutomationsPageEntry } from './automations-page-history'

const previousViewKey = {
  activity: 'previousViewBeforeActivity',
  automations: 'previousViewBeforeAutomations',
  space: 'previousViewBeforeSpace',
  skills: 'previousViewBeforeSkills',
  artifacts: 'previousViewBeforeArtifacts',
  agenda: 'previousViewBeforeAgenda',
  architecture: 'previousViewBeforeArchitecture',
  workbench: 'previousViewBeforeWorkbench',
  mobile: 'previousViewBeforeMobile',
  plugins: 'previousViewBeforePlugins'
} as const

type Page = keyof typeof previousViewKey

export function createUiViewActions(set: UISliceSet, get: UISliceGet): Partial<UISlice> {
  function enterPage(
    view: Page,
    pending?: Partial<Pick<UISlice, 'pendingSkillShareId' | 'pendingSkillsSharedView'>>
  ) {
    const key = previousViewKey[view]
    return set((state) => ({
      activeView: view,
      [key]: state.activeView === view ? state[key] : state.activeView,
      ...pending
    }))
  }

  function closeHistoryPage(view: Page & WorktreeNavHistorySimpleViewEntry) {
    return set((state) => ({
      activeView: state[previousViewKey[view]],
      worktreeNavHistoryIndex: rewindHistoryIndexPastView(state, view)
    }))
  }

  return {
    openActivityPage: () => {
      enterPage('activity')
    },
    closeActivityPage: () => set((state) => ({ activeView: state.previousViewBeforeActivity })),
    selectedAutomationId: null,
    setSelectedAutomationId: (id) => set({ selectedAutomationId: id }),
    pendingAutomationRunNavigation: null,
    setPendingAutomationRunNavigation: (navigation) =>
      set({ pendingAutomationRunNavigation: navigation }),
    automationsPageLocationRequest: null,
    setAutomationsPageLocationRequest: (location) =>
      set({ automationsPageLocationRequest: location }),
    recordAutomationsPageVisit: (location) => {
      // Why: replaying an entry must not record it again and truncate the forward stack.
      if (get().isNavigatingHistory) {
        set({ automationsPageNextVisitMode: 'push' })
        return
      }
      set((state) => ({
        ...appendAutomationsPageEntry(state, location, state.automationsPageNextVisitMode),
        automationsPageNextVisitMode: 'push'
      }))
    },
    automationsPageNextVisitMode: 'push',
    setAutomationsPageNextVisitMode: (mode) => set({ automationsPageNextVisitMode: mode }),
    automationsPageFocusTitleOnOpen: false,
    setAutomationsPageFocusTitleOnOpen: (value) => set({ automationsPageFocusTitleOnOpen: value }),
    openAutomationsPage: () => {
      const state = get()
      if (state.activeView === 'workbench' && state.previousViewBeforeWorkbench === 'automations') {
        state.closeWorkbenchPage()
        set({ automationsPageFocusTitleOnOpen: true, automationsPageBotFilterRequest: null })
        return
      }
      // Why: an open page already recorded its sub-page; a second sentinel would be a dead Back step.
      if (
        state.activeView !== 'automations' ||
        !isAutomationsHistoryEntry(state.worktreeNavHistory[state.worktreeNavHistoryIndex])
      ) {
        state.recordViewVisit('automations')
      }
      // Why: a bot's filter request is for the visit that set it, never a later ordinary open.
      set({
        automationsPageNextVisitMode: 'push',
        automationsPageFocusTitleOnOpen: true,
        automationsPageBotFilterRequest: null
      })
      enterPage('automations')
    },
    automationsPageBotFilterRequest: null,
    setAutomationsPageBotFilterRequest: (bot) => set({ automationsPageBotFilterRequest: bot }),
    closeAutomationsPage: () =>
      set((state) => ({
        activeView: state.previousViewBeforeAutomations,
        automationsPageBotFilterRequest: null,
        worktreeNavHistoryIndex: rewindHistoryIndexPastView(state, 'automations'),
        automationsPageNextVisitMode: 'push'
      })),
    openSpacePage: () => {
      void get().recordFeatureInteraction?.('workspace-cleanup')
      if (typeof window !== 'undefined' && window.api?.workspaceSpace?.openWindow) {
        void window.api.workspaceSpace.openWindow()
        return
      }
      enterPage('space')
    },
    closeSpacePage: () => set((state) => ({ activeView: state.previousViewBeforeSpace })),
    openSkillsPage: () => {
      get().recordViewVisit('skills')
      enterPage('skills')
    },
    closeSkillsPage: () => closeHistoryPage('skills'),
    botTemplateSelected: null,
    selectBotTemplate: (templateId) => set({ botTemplateSelected: templateId }),
    openSkillShare: (shareId) => {
      get().recordViewVisit('skills')
      enterPage('skills', { pendingSkillShareId: shareId })
    },
    clearPendingSkillShare: () => set({ pendingSkillShareId: null }),
    openSkillsSharedLinks: () => {
      get().recordViewVisit('skills')
      enterPage('skills', { pendingSkillsSharedView: true })
    },
    clearPendingSkillsSharedView: () => set({ pendingSkillsSharedView: false }),
    openArtifactsPage: () => {
      get().recordViewVisit('artifacts')
      enterPage('artifacts')
    },
    closeArtifactsPage: () => closeHistoryPage('artifacts'),
    openAgendaPage: () => {
      if (get().activeView === 'agenda') {
        return
      }
      get().recordViewVisit('agenda')
      enterPage('agenda')
    },
    closeAgendaPage: () => closeHistoryPage('agenda'),
    openArchitecturePage: (focus = null) => {
      if (get().activeView === 'architecture') {
        return
      }
      get().recordViewVisit('architecture')
      set((state) => ({
        activeView: 'architecture',
        architectureFocus: focus,
        previousViewBeforeArchitecture:
          state.activeView === 'architecture'
            ? state.previousViewBeforeArchitecture
            : state.activeView
      }))
    },
    closeArchitecturePage: () => closeHistoryPage('architecture'),
    openWorkbenchPage: () => {
      const state = get()
      if (
        state.activeView === 'automations' &&
        state.previousViewBeforeAutomations === 'workbench'
      ) {
        state.closeAutomationsPage()
        return
      }
      state.recordViewVisit('workbench')
      enterPage('workbench')
    },
    closeWorkbenchPage: () => closeHistoryPage('workbench'),
    openMobilePage: () => enterPage('mobile'),
    closeMobilePage: () => set((state) => ({ activeView: state.previousViewBeforeMobile })),
    openPluginsPage: () => enterPage('plugins'),
    closePluginsPage: () => set((state) => ({ activeView: state.previousViewBeforePlugins })),
    setNewWorkspaceDraft: (draft) => set({ newWorkspaceDraft: draft }),
    clearNewWorkspaceDraft: () => set({ newWorkspaceDraft: null })
  }
}
