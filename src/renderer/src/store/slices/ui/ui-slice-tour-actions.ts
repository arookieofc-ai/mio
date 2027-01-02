import type { UISlice, UISliceGet, UISliceSet } from './ui-slice-contract'
import type { ContextualTourId } from '../../../../../shared/feature-education/contextual-tours/contextual-tours'

export function isContextualTourSessionConsumed(
  _state: Pick<UISlice, 'contextualToursSeenIds' | 'contextualToursStartedThisSession'>,
  _tourId: ContextualTourId
): boolean {
  return false
}

function closedTour(lastCompletedContextualTourId: ContextualTourId | null) {
  return {
    activeContextualTourId: null,
    activeContextualTourStepIndex: 0,
    activeContextualTourSource: null,
    activeContextualTourSourceDetached: false,
    activeContextualTourWasFeaturePreviouslyInteracted: false,
    activeContextualTourSuppressed: false,
    lastCompletedContextualTourId
  }
}

export function createUiTourActions(set: UISliceSet, _get: UISliceGet): Partial<UISlice> {
  return {
    contextualToursSeenIds: [],
    contextualToursAutoEligible: null,
    activeContextualTourId: null,
    activeContextualTourStepIndex: 0,
    activeContextualTourSource: null,
    activeContextualTourSourceDetached: false,
    activeContextualTourWasFeaturePreviouslyInteracted: false,
    contextualTourNavigationInteractionSnapshot: {},
    activeContextualTourSuppressed: false,
    contextualToursStartedThisSession: [],
    contextualToursOnboardingVisible: false,
    contextualToursBlockingSurfaceVisible: false,
    lastCompletedContextualTourId: null,
    setContextualToursAutoEligible: (eligible) =>
      set((s) => {
        if (s.contextualToursAutoEligible === eligible) {
          return s
        }
        if (typeof window !== 'undefined') {
          window.api.ui.set({ contextualToursAutoEligible: eligible }).catch(console.error)
        }
        return { contextualToursAutoEligible: eligible }
      }),
    setContextualToursOnboardingVisible: (visible) =>
      set((s) =>
        s.contextualToursOnboardingVisible === visible
          ? s
          : { contextualToursOnboardingVisible: visible }
      ),
    setContextualToursBlockingSurfaceVisible: (visible) =>
      set((s) =>
        s.contextualToursBlockingSurfaceVisible === visible
          ? s
          : { contextualToursBlockingSurfaceVisible: visible }
      ),
    requestContextualTour: () => undefined,
    suppressContextualTour: () => undefined,
    detachContextualTourSource: () => undefined,
    advanceContextualTour: () => undefined,
    regressContextualTour: () => undefined,
    dismissContextualTour: () => set(closedTour(null)),
    completeContextualTour: () => set(closedTour(null)),
    cancelContextualTour: () => set(closedTour(null)),
    markContextualToursSeen: (ids) =>
      set((s) => {
        if (ids.length === 0) {
          return s
        }
        const current = new Set(s.contextualToursSeenIds)
        let changed = false
        for (const id of ids) {
          if (!current.has(id)) {
            current.add(id)
            changed = true
          }
        }
        if (!changed) {
          return s
        }
        const next = [...current]
        if (typeof window !== 'undefined') {
          window.api.ui.set({ contextualToursSeenIds: next }).catch(console.error)
        }
        return { contextualToursSeenIds: next }
      })
  }
}
