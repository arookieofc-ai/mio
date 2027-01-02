import type { PersistedUIState } from '../../../../../shared/mio-profiles/persisted-ui-state-types'
import type { UISlice, UISliceGet, UISliceSet } from './ui-slice-contract'
import { getSetupScriptPromptDismissalKey } from '../../../runtime/repo-hooks/setup-script-prompt'
import {
  withMioHookRepoAlwaysTrusted,
  withMioHookScriptConfirmed
} from '../../../../../shared/workspace-setup/hooks/mio-hook-trust-entries'

type NoticeFlag = Extract<
  keyof UISlice & keyof PersistedUIState,
  `${string}Dismissed` | `${string}NoticeSeen`
>

export function createUiTrustActions(set: UISliceSet, _get: UISliceGet): Partial<UISlice> {
  function markSeen(flag: NoticeFlag) {
    return set((state) => {
      if (state[flag]) {
        return state
      }
      window.api.ui.set({ [flag]: true }).catch(console.error)
      return { [flag]: true }
    })
  }

  return {
    trustedMioHooks: {},
    markMioHookScriptConfirmed: (repoId, kind, contentHash) =>
      set((s) => {
        const next = withMioHookScriptConfirmed(s.trustedMioHooks, repoId, kind, contentHash)
        if (next === s.trustedMioHooks) {
          return s
        }
        window.api.ui.set({ trustedMioHooks: next }).catch(console.error)
        return { trustedMioHooks: next }
      }),
    markMioHookRepoAlwaysTrusted: (repoId) =>
      set((s) => {
        const next = withMioHookRepoAlwaysTrusted(s.trustedMioHooks, repoId)
        if (next === s.trustedMioHooks) {
          return s
        }
        window.api.ui.set({ trustedMioHooks: next }).catch(console.error)
        return { trustedMioHooks: next }
      }),
    clearMioHookTrustForRepo: (repoId) =>
      set((s) => {
        if (!(repoId in s.trustedMioHooks)) {
          return s
        }
        const next = { ...s.trustedMioHooks }
        delete next[repoId]
        window.api.ui.set({ trustedMioHooks: next }).catch(console.error)
        return { trustedMioHooks: next }
      }),
    setupScriptPromptDismissedRepoIds: [],
    dismissSetupScriptPrompt: (repoHostIdentity) =>
      set((s) => {
        const dismissalKey = getSetupScriptPromptDismissalKey(repoHostIdentity)
        if (!repoHostIdentity || s.setupScriptPromptDismissedRepoIds.includes(dismissalKey)) {
          return s
        }
        const next = [...s.setupScriptPromptDismissedRepoIds, dismissalKey]
        window.api.ui.set({ setupScriptPromptDismissedRepoIds: next }).catch(console.error)
        return { setupScriptPromptDismissedRepoIds: next }
      }),
    setupGuideSidebarDismissed: false,
    setSetupGuideSidebarDismissed: (dismissed) =>
      set((s) => {
        if (s.setupGuideSidebarDismissed === dismissed) {
          return s
        }
        window.api.ui.set({ setupGuideSidebarDismissed: dismissed }).catch(console.error)
        return { setupGuideSidebarDismissed: dismissed }
      }),
    setupGuideBrowserMilestoneMigrated: true,
    setupGuideBrowserMilestoneLegacyComplete: false,
    markSetupGuideBrowserMilestoneMigrated: (legacyComplete) =>
      set((s) => {
        if (
          s.setupGuideBrowserMilestoneMigrated &&
          s.setupGuideBrowserMilestoneLegacyComplete === legacyComplete
        ) {
          return s
        }
        const updates = {
          setupGuideBrowserMilestoneMigrated: true,
          setupGuideBrowserMilestoneLegacyComplete: legacyComplete
        }
        window.api.ui.set(updates).catch(console.error)
        return updates
      }),
    browserImportHintHidden: false,
    setBrowserImportHintHidden: (hidden) =>
      set((s) => {
        if (s.browserImportHintHidden === hidden) {
          return s
        }
        window.api.ui.set({ browserImportHintHidden: hidden }).catch(console.error)
        return { browserImportHintHidden: hidden }
      }),
    mobileEmulatorTabIntroDismissed: false,
    dismissMobileEmulatorTabIntro: () => markSeen('mobileEmulatorTabIntroDismissed'),
    mobileEmulatorAgentSetupDismissed: false,
    dismissMobileEmulatorAgentSetup: () => markSeen('mobileEmulatorAgentSetupDismissed'),
    projectOrderManualDefaultNoticeDismissed: true,
    dismissProjectOrderManualDefaultNotice: () =>
      markSeen('projectOrderManualDefaultNoticeDismissed'),
    // Why: default true so pre-hydration / new sessions never flash the change notice before persistence resolves.
    usagePercentageDisplayChangeNoticeDismissed: true,
    dismissUsagePercentageDisplayChangeNotice: () =>
      markSeen('usagePercentageDisplayChangeNoticeDismissed'),
    statusBarCompactChangeNoticeDismissed: true,
    dismissStatusBarCompactChangeNotice: () => markSeen('statusBarCompactChangeNoticeDismissed'),
    usageEmptyStateDismissed: false,
    dismissUsageEmptyState: () => markSeen('usageEmptyStateDismissed'),
    // Why default true: nothing may toast before hydration reads the persisted flag.
    codexTerminalServerIsolationNoticeSeen: true,
    markCodexTerminalServerIsolationNoticeSeen: () =>
      markSeen('codexTerminalServerIsolationNoticeSeen'),
    codexSharedSettingsNoticeSeen: true,
    markCodexSharedSettingsNoticeSeen: () => markSeen('codexSharedSettingsNoticeSeen'),
    worktreeCardsUpdateNoticeSeen: true,
    markWorktreeCardsUpdateNoticeSeen: () => markSeen('worktreeCardsUpdateNoticeSeen'),
    worktreeCardsIntroNoticeSeen: true,
    markWorktreeCardsIntroNoticeSeen: () => markSeen('worktreeCardsIntroNoticeSeen'),
    worktreeCardsIntroChoice: null,
    setWorktreeCardsIntroChoice: (choice) => set({ worktreeCardsIntroChoice: choice }),
    worktreeCardsIntroKeptHintOpen: false,
    setWorktreeCardsIntroKeptHintOpen: (open) => set({ worktreeCardsIntroKeptHintOpen: open }),
    threadsStatusTipSeen: true,
    markThreadsStatusTipSeen: () =>
      set((s) => {
        if (s.threadsStatusTipSeen) {
          return s
        }
        window.api.ui.set({ threadsStatusTipSeen: true }).catch(console.error)
        return { threadsStatusTipSeen: true }
      }),
    claudeDiffPanelNoticeSeen: true,
    markClaudeDiffPanelNoticeSeen: () => markSeen('claudeDiffPanelNoticeSeen')
  }
}
