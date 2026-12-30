import { flushProfileSettings, type SettingsFlushOptions } from './settings-flush'
import { notifySettingsApplied, type SettingsAppliedListener } from './settings-applied-listeners'
import {
  advanceAgentHookAdmission,
  type BirthProofStore
} from '../../../agent-hooks/installation/agent-hook-birth-proof'
import { normalizeFeatureTipIds } from '../../../../shared/feature-education/feature-tips'
import type { GlobalSettings } from '../../../../shared/settings/global-settings-types'
import type { OnboardingChecklistState } from '../../../../shared/onboarding/onboarding-state-types'
import type { PersistedState } from '../../../../shared/mio-profiles/persisted-state-types'
import { getDefaultOnboardingState } from '../../../../shared/onboarding/onboarding-defaults'
import type { FeatureInteractionId } from '../../../../shared/feature-education/interactions/feature-interaction-catalog'
import {
  chatUiLaunchTipVariant,
  parseChatUiLaunchTipAudience,
  type ChatUiLaunchTipVariant
} from '../../../../shared/feature-education/chat-ui-launch-tip-audience'
import {
  updateSettings as updateSettingsOperation,
  type SettingsMutationOperations
} from '../../applying-settings/settings-update'
import { getPersistedUI } from '../../applying-settings/ui-state-read'
import { updatePersistedUI, type UIUpdateOperations } from '../../applying-settings/ui-state-update'
import {
  recordFeatureInteraction as recordFeatureInteractionOperation,
  type FeatureInteractionOperations
} from '../../applying-settings/feature-interaction-recording'

import type { StoreRuntimeState } from '../store-runtime-state'
import { persistGithubCache } from '../github-cache/github-cache-persistence'
import type { WriteSchedulingOperations } from '../profile-writing/write-scheduling'
import { scheduleSave } from '../profile-writing/write-scheduling'
import { recordSwitchWrites, type SwitchWrites } from './settings-flush-rollback'
import { bumpLocalWorktreeScanGeneration } from '../../../workspaces/catalog/local-worktree-scan-generation'

type ProfilePreferencesRuntime = Pick<
  StoreRuntimeState,
  | 'activeViewPreference'
  | 'dataFile'
  | 'githubCacheDirty'
  | 'githubCachePersistedAt'
  | 'githubCacheLegacyFileHash'
  | 'githubCachePersistenceDisabled'
  | 'githubCachePersistTimer'
  | 'githubCacheRetryDelayMs'
  | 'githubCacheRows'
  | 'githubCacheWriteListeners'
  | 'profileMaintenancePending'
  | 'quitFlushStarted'
  | 'writesFrozen'
  | 'protectedSecrets'
  | 'runDurableMutation'
  | 'settingsAppliedListeners'
  | 'settingsChangeListeners'
  | 'state'
  | 'uiChangeListeners'
  | 'onboardingChangeListeners'
>

const profilePreferencesContext = Symbol('ProfilePreferences')
export type ProfilePreferencesContext = {
  runtime: ProfilePreferencesRuntime
  scheduling: WriteSchedulingOperations
  switchWrites: SwitchWrites
  committedHooks?: Pick<
    GlobalSettings,
    'agentHookAdmission' | 'agentStatusHooksEnabled' | 'disabledTuiAgents'
  >
}

export class ProfilePreferences {
  readonly [profilePreferencesContext]: ProfilePreferencesContext

  constructor(runtime: ProfilePreferencesRuntime, scheduling: WriteSchedulingOperations) {
    this[profilePreferencesContext] = { runtime, scheduling, switchWrites: {} }
  }

  getSettings(): GlobalSettings {
    const { runtime, committedHooks } = this[profilePreferencesContext]
    return committedHooks
      ? { ...runtime.state.settings, ...committedHooks }
      : runtime.state.settings
  }

  onSettingsChanged(
    listener: (
      updates: Partial<GlobalSettings>,
      settings: GlobalSettings,
      originWebContentsId?: number
    ) => void
  ): () => void {
    this[profilePreferencesContext].runtime.settingsChangeListeners.add(listener)
    return () => {
      this[profilePreferencesContext].runtime.settingsChangeListeners.delete(listener)
    }
  }

  onUIChanged(listener: (ui: PersistedState['ui']) => void): () => void {
    this[profilePreferencesContext].runtime.uiChangeListeners.add(listener)
    return () => {
      this[profilePreferencesContext].runtime.uiChangeListeners.delete(listener)
    }
  }

  /** Runs inside every settings write, before its save, and again when a failed save takes it back. */
  onSettingsApplied(listener: SettingsAppliedListener): () => void {
    const listeners = this[profilePreferencesContext].runtime.settingsAppliedListeners
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  }

  updateSettings(
    updates: Partial<GlobalSettings>,
    options: { notifyListeners?: boolean; originWebContentsId?: number } = {}
  ): GlobalSettings {
    const context = this[profilePreferencesContext]
    const operations = getSettingsMutationOperations(this)
    const previous = context.runtime.state.settings
    updateSettingsOperation(
      {
        ...operations,
        scheduleSave: () => {
          recordSwitchWrites(context.switchWrites, updates)
          operations.scheduleSave()
        }
      },
      updates,
      options
    )
    notifySettingsApplied(context.runtime, previous)
    return context.runtime.state.settings
  }

  updateSettingsAndFlush(
    updates: Partial<GlobalSettings>,
    options: SettingsFlushOptions = {}
  ): Promise<GlobalSettings> {
    return flushProfileSettings(
      this[profilePreferencesContext],
      this,
      updates,
      options,
      (changed, origin) => notifySettingsChanged(this, changed, origin)
    )
  }

  getFeatureTipsSeenIds(): string[] {
    return normalizeFeatureTipIds(
      this[profilePreferencesContext].runtime.state.ui?.featureTipsSeenIds
    )
  }

  getUI(): PersistedState['ui'] {
    return getPersistedUI(
      this[profilePreferencesContext].runtime.state,
      this[profilePreferencesContext].runtime.activeViewPreference.get()
    )
  }

  updateUI(updates: Partial<PersistedState['ui']>): void {
    updatePersistedUI(getUIUpdateOperations(this), updates)
  }

  recordFeatureInteraction(id: FeatureInteractionId, count = 1): PersistedState['ui'] {
    return recordFeatureInteractionOperation(getFeatureInteractionOperations(this), id, count)
  }

  getOnboarding(): PersistedState['onboarding'] {
    const defaults = getDefaultOnboardingState()
    return {
      ...defaults,
      ...this[profilePreferencesContext].runtime.state.onboarding,
      checklist: {
        ...defaults.checklist,
        ...this[profilePreferencesContext].runtime.state.onboarding?.checklist
      }
    }
  }

  onOnboardingChanged(listener: (onboarding: PersistedState['onboarding']) => void): () => void {
    this[profilePreferencesContext].runtime.onboardingChangeListeners.add(listener)
    return () => {
      this[profilePreferencesContext].runtime.onboardingChangeListeners.delete(listener)
    }
  }

  updateOnboarding(
    updates: Partial<Omit<PersistedState['onboarding'], 'checklist'>> & {
      checklist?: Partial<OnboardingChecklistState>
    }
  ): PersistedState['onboarding'] {
    const current = this.getOnboarding()
    this[profilePreferencesContext].runtime.state.onboarding = {
      ...current,
      ...updates,
      checklist: {
        ...current.checklist,
        ...updates.checklist
      }
    }
    scheduleSave(this[profilePreferencesContext].scheduling, ['onboarding'])
    const state = this.getOnboarding()
    // Store merges this domain's prototype, so `this` carries the birth-proof surface at runtime.
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the merged prototype supplies BirthProofStore; the runtime surface is verified by agent-hook-birth-proof tests.
    void advanceAgentHookAdmission(this as unknown as BirthProofStore)
    for (const listener of this[profilePreferencesContext].runtime.onboardingChangeListeners) {
      try {
        listener(state)
      } catch (error) {
        console.warn('[onboarding] a change listener threw', error)
      }
    }
    return state
  }

  getChatUiLaunchTipVariant(): ChatUiLaunchTipVariant {
    return chatUiLaunchTipVariant(
      parseChatUiLaunchTipAudience(
        this[profilePreferencesContext].runtime.state.chatUiLaunchTipAudience
      )
    )
  }

  getGitHubCache(): PersistedState['githubCache'] {
    return this[profilePreferencesContext].runtime.state.githubCache
  }

  setGitHubCache(cache: PersistedState['githubCache']): void {
    // Cache polls write a sidecar at flush; scheduling a full profile save here amplifies every poll.
    this[profilePreferencesContext].runtime.state.githubCache = cache
    this[profilePreferencesContext].runtime.githubCacheDirty = true
    persistGithubCache(this[profilePreferencesContext].runtime, 'routine')
    for (const listener of this[profilePreferencesContext].runtime.githubCacheWriteListeners) {
      listener()
    }
  }

  onGitHubCacheWritten(listener: () => void): () => void {
    this[profilePreferencesContext].runtime.githubCacheWriteListeners.add(listener)
    return () => {
      this[profilePreferencesContext].runtime.githubCacheWriteListeners.delete(listener)
    }
  }
}

export function notifySettingsChanged(
  owner: ProfilePreferences,
  updates: Partial<GlobalSettings>,
  originWebContentsId?: number
): void {
  for (const listener of owner[profilePreferencesContext].runtime.settingsChangeListeners) {
    listener(updates, owner.getSettings(), originWebContentsId)
  }
}

export function notifyUIChanged(owner: ProfilePreferences): void {
  if (owner[profilePreferencesContext].runtime.uiChangeListeners.size === 0) {
    return
  }
  const ui = owner.getUI()
  for (const listener of owner[profilePreferencesContext].runtime.uiChangeListeners) {
    // State is already applied; a broadcast failure must not fail the update (e.g. the shutdown checkpoint).
    try {
      listener(ui)
    } catch (error) {
      console.error('[preferences] UI change listener failed:', error)
    }
  }
}

export function getSettingsMutationOperations(
  owner: ProfilePreferences
): SettingsMutationOperations {
  return {
    state: owner[profilePreferencesContext].runtime.state,
    bumpLocalWorktreeScanGeneration,
    removeRetainedBlob: (slot) =>
      owner[profilePreferencesContext].runtime.protectedSecrets.removeRetainedBlob(slot),
    scheduleSave: () => scheduleSave(owner[profilePreferencesContext].scheduling, ['settings']),
    notifySettingsChanged: (updates, originWebContentsId) =>
      notifySettingsChanged(owner, updates, originWebContentsId)
  }
}

export function getUIUpdateOperations(owner: ProfilePreferences): UIUpdateOperations {
  return {
    state: owner[profilePreferencesContext].runtime.state,
    removeRetainedBlob: (slot) =>
      owner[profilePreferencesContext].runtime.protectedSecrets.removeRetainedBlob(slot),
    setActiveView: (activeView) =>
      owner[profilePreferencesContext].runtime.activeViewPreference.set(activeView),
    getUI: () => owner.getUI(),
    scheduleSave: () => scheduleSave(owner[profilePreferencesContext].scheduling, ['ui']),
    notifyUIChanged: () => notifyUIChanged(owner)
  }
}

export function getFeatureInteractionOperations(
  owner: ProfilePreferences
): FeatureInteractionOperations {
  return {
    state: owner[profilePreferencesContext].runtime.state,
    scheduleSave: (domains) => scheduleSave(owner[profilePreferencesContext].scheduling, domains),
    notifyUIChanged: () => notifyUIChanged(owner),
    getUI: () => owner.getUI()
  }
}
