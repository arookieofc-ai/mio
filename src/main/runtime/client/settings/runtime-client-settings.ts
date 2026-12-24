import { applyPRBotAuthorOverride } from '../../../../shared/source-control/review-comments/pr-bot-author-overrides'
import {
  applyTerminalQuickCommandMutation,
  type TerminalQuickCommandMutation
} from '../../../../shared/terminal/quick-commands/terminal-quick-commands'
import { haveSameDisabledTuiAgents } from '../../../../shared/agent-launch/catalog/tui-agent-selection'
import { applyNativeChatSessionOptionSettingsMutation } from '../../../../shared/native-chat/input/session-options/native-chat-session-option-defaults'
import type { NativeChatSessionOptionSettingsMutation } from '../../../../shared/native-chat/input/native-chat-session-options'
import type { TerminalQuickCommand } from '../../../../shared/terminal/quick-commands/terminal-quick-command-types'
import {
  agentLaunchSettingsMutationUpdates,
  projectAgentLaunchSettings,
  type AgentLaunchSettings,
  type AgentLaunchSettingsMutation
} from '../../../../shared/agent-launch/choices/agent-launch-settings'
import { legacyLaunchTextUpdates } from '../../../../shared/agent-launch/choices/agent-launch-permission-updates'
import { agentLaunchSettingsRollbackUpdates } from '../../terminal/launch/agent-launch-settings-rollback'
import { hermesLaunchNeedsPlugin } from '../../../hermes/hermes-arguments-profile'
import type {
  RuntimeClientSettings,
  RuntimeClientSettingsUpdate
} from './runtime-client-settings-shape'
import type { RuntimeClientEvent } from '../../../../shared/remote-runtime/session-graph/runtime-client-events'
import { noteAgentHookSettingsEdit } from '../../../agent-hooks/installation/first-cli-launch-hook-notice'
import { projectRuntimeClientSettings } from './runtime-client-settings-projection'
import * as hookReconcile from './runtime-client-settings-hook-reconcile'
import { getDefaultNotificationSettings } from '../../../../shared/notifications/notification-settings-defaults'
import type { GlobalSettings } from '../../../../shared/settings/global-settings-types'
import {
  isPortableSettingKey,
  isValidPortableSetting,
  PORTABLE_SETTING_KEYS
} from '../../../../shared/settings/settings-file/portable-settings'

/** Which Mio cloud services this host registered; headless hosts register none. */
export type RuntimeSharingServicePresence = {
  artifacts(): boolean
  skills(): boolean
}

export class RuntimeClientSettingsController {
  private reconciliationGeneration = 0
  private reconciliationTail: Promise<void> = Promise.resolve()

  constructor(
    private readonly store: hookReconcile.SettingsStore | null,
    private readonly notifyReposChanged: (() => void) | undefined = undefined,
    private readonly sharingServices: RuntimeSharingServicePresence | undefined = undefined,
    private readonly isHeadless: () => boolean = () => false,
    private readonly emitClientEvent?: (event: RuntimeClientEvent) => void
  ) {}

  get(): RuntimeClientSettings {
    if (!this.store?.getSettings) {
      throw new Error('runtime_unavailable')
    }
    return projectRuntimeClientSettings(
      this.store.getSettings(),
      this.sharingServices,
      this.isHeadless()
    )
  }

  /** Settings this computer's settings.json decides; never the file's own bookkeeping. */
  getPortable(): {
    settings: Partial<GlobalSettings>
    settingsFileState: GlobalSettings['settingsFileState']
  } {
    if (!this.store?.getSettings) {
      throw new Error('runtime_unavailable')
    }
    const settings = this.store.getSettings()
    const portable: Record<string, unknown> = {}
    for (const key of PORTABLE_SETTING_KEYS) {
      portable[key] = settings[key]
    }
    return {
      settings: portable as Partial<GlobalSettings>,
      settingsFileState: settings.settingsFileState
    }
  }

  /** Writes only valid portable keys; `settings.json` records the rest. */
  updatePortable(updates: Partial<GlobalSettings>): {
    settings: Partial<GlobalSettings>
    settingsFileState: GlobalSettings['settingsFileState']
  } {
    if (!this.store?.getSettings || !this.store.updateSettings) {
      throw new Error('runtime_unavailable')
    }
    const accepted: Record<string, unknown> = {}
    for (const [key, value] of Object.entries(updates)) {
      if (isPortableSettingKey(key) && isValidPortableSetting(key, value)) {
        accepted[key] = value
      }
    }
    if (Object.keys(accepted).length > 0) {
      this.store.updateSettings(accepted, { notifyListeners: true })
    }
    return this.getPortable()
  }

  async update(updates: RuntimeClientSettingsUpdate): Promise<RuntimeClientSettings> {
    if (!this.store?.getSettings || !this.store.updateSettings) {
      throw new Error('runtime_unavailable')
    }
    const heldProof = hookReconcile.pendingBirthProof()
    const pending = hookReconcile.loadAgentHookEdit(this.store, updates, heldProof)
    const hooks = pending ? await pending : null
    let beforeSettings = this.store.getSettings()
    const { agentDefaultArgs, agentDefaultEnv, hostNotifications, ...otherUpdates } = updates
    delete otherUpdates.manualAccountSwitchAt
    // Legacy clients can select an agent or a shell, but cannot select None.
    const patch = {
      ...otherUpdates,
      ...(hostNotifications
        ? {
            notifications: {
              ...(beforeSettings.notifications ?? getDefaultNotificationSettings()),
              ...hostNotifications
            }
          }
        : {}),
      // An older client writes Arguments as it reads them, flag included.
      ...(agentDefaultArgs !== undefined || agentDefaultEnv !== undefined
        ? legacyLaunchTextUpdates(
            beforeSettings,
            { agentDefaultArgs, agentDefaultEnv },
            process.platform
          )
        : {}),
      ...(updates.defaultTuiAgent !== undefined ? { newWorkspaceSetupOnly: false } : {}),
      ...(updates.agentDefaultSurface !== undefined ? { agentDefaultSurfaceChosen: true } : {})
    }
    if (hooks) {
      const saved = await hooks.saveAgentHookEdit(this.store, patch)
      beforeSettings = saved.before
      const finish = noteAgentHookSettingsEdit(
        this.store,
        beforeSettings,
        saved.result,
        updates.agentStatusHooksEnabled === true
      )
      void saved.hookResult.then((statuses) =>
        finish(statuses, (notice) => this.emitClientEvent?.({ type: 'agentHookNotice', notice }))
      )
      if (!hookReconcile.isModeOnlyHookEdit(updates)) {
        await saved.hookResult
      }
    } else if (updates.agentCliUpdateMode && this.store.updateSettingsAndFlush) {
      await this.store.updateSettingsAndFlush(patch, { notifyListeners: true })
    } else {
      this.store.updateSettings(patch, { notifyListeners: true })
    }
    const settings = this.store.getSettings()
    await hookReconcile.reconcileAgentView(beforeSettings, settings, updates, this.store, heldProof)
    // Nesting moves the worktree roots the base-directory watcher follows.
    if (updates.worktreeVisibilityDefaults !== undefined || updates.nestWorkspaces !== undefined) {
      this.notifyReposChanged?.()
    }
    const reconcile = hookReconcile.settingsUpdateHookReconcile(beforeSettings, settings, updates)
    if (reconcile) {
      await this.reconcileManagedAgentHooks({ hermesOnly: reconcile === 'hermes', heldProof })
    }
    return this.get()
  }

  /** settings.json wrote portable settings directly; run the follow-ups an `update` would have. */
  async applyExternalChange(args: {
    updates: Partial<GlobalSettings>
    before: GlobalSettings
    result: GlobalSettings
  }): Promise<void> {
    const { updates, before, result: settings } = args
    const heldProof = hookReconcile.pendingBirthProof()
    await hookReconcile.reconcileAgentView(before, settings, updates, this.store ?? null, heldProof)
    if (updates.worktreeVisibilityDefaults !== undefined || updates.nestWorkspaces !== undefined) {
      this.notifyReposChanged?.()
    }
    const reconcile = hookReconcile.settingsUpdateHookReconcile(before, settings, updates)
    if (reconcile) {
      await this.reconcileManagedAgentHooks({ hermesOnly: reconcile === 'hermes', heldProof })
    }
  }

  getTerminalQuickCommands(): TerminalQuickCommand[] {
    if (!this.store?.getSettings) {
      throw new Error('runtime_unavailable')
    }
    return this.store.getSettings().terminalQuickCommands ?? []
  }

  getAgentLaunch(): AgentLaunchSettings {
    if (!this.store?.getSettings) {
      throw new Error('runtime_unavailable')
    }
    return projectAgentLaunchSettings(this.store.getSettings(), process.platform)
  }

  async mutateAgentLaunch(mutation: AgentLaunchSettingsMutation): Promise<AgentLaunchSettings> {
    const store = this.store
    if (!store?.getSettings || !store.updateSettings || !store.runDurableMutation) {
      throw new Error('runtime_unavailable')
    }
    const applySettings = store.updateSettings.bind(store)
    const heldProof = hookReconcile.pendingBirthProof()
    const committed = await store.runDurableMutation(() => {
      const before = store.getSettings()
      const updates = agentLaunchSettingsMutationUpdates(before, mutation, process.platform)
      applySettings(updates, { notifyListeners: true })
      const applied = store.getSettings()
      return {
        value: {
          settings: projectAgentLaunchSettings(applied, process.platform),
          reconcileHooks:
            updates.disabledTuiAgents !== undefined &&
            !haveSameDisabledTuiAgents(before.disabledTuiAgents, applied.disabledTuiAgents),
          reconcileHermesHooks: hermesLaunchNeedsPlugin(before, applied)
        },
        writtenHostIds: [] as const,
        rollback: () => {
          const rollback = agentLaunchSettingsRollbackUpdates(
            before,
            applied,
            store.getSettings(),
            updates
          )
          if (Object.keys(rollback).length > 0) {
            applySettings(rollback, { notifyListeners: true })
          }
        }
      }
    })
    if (committed.reconcileHooks || committed.reconcileHermesHooks) {
      void this.reconcileManagedAgentHooks({
        hermesOnly: !committed.reconcileHooks,
        heldProof: heldProof ?? hookReconcile.pendingBirthProof()
      }).catch((error) => {
        console.error(
          '[agent-hooks] Failed to reconcile managed hooks after saving launch settings:',
          error
        )
      })
    }
    return committed.settings
  }

  updateTerminalQuickCommands(mutation: TerminalQuickCommandMutation): TerminalQuickCommand[] {
    if (!this.store?.getSettings || !this.store.updateSettings) {
      throw new Error('runtime_unavailable')
    }
    const current = this.getTerminalQuickCommands()
    const next = applyTerminalQuickCommandMutation(current, mutation)
    this.store.updateSettings({ terminalQuickCommands: next }, { notifyListeners: true })
    return this.getTerminalQuickCommands()
  }

  updatePRBotAuthorOverride(args: { author: string; isBot: boolean }): RuntimeClientSettings {
    if (!this.store?.getSettings || !this.store.updateSettings) {
      throw new Error('runtime_unavailable')
    }
    const current = this.store.getSettings().prBotAuthorOverrides
    this.store.updateSettings(
      { prBotAuthorOverrides: applyPRBotAuthorOverride(current, args.author, args.isBot) },
      { notifyListeners: true }
    )
    return this.get()
  }

  updateNativeChatSessionOptions(mutation: NativeChatSessionOptionSettingsMutation): void {
    if (!this.store?.getSettings || !this.store.updateSettings) {
      throw new Error('runtime_unavailable')
    }
    const next = applyNativeChatSessionOptionSettingsMutation(
      this.store.getSettings().nativeChatSessionOptions,
      mutation
    )
    if (next) {
      this.store.updateSettings({ nativeChatSessionOptions: next }, { notifyListeners: true })
    }
  }

  /** `hermesOnly` leaves other agents alone; a full reconcile queued after it covers Hermes too. */
  private reconcileManagedAgentHooks({
    hermesOnly = false,
    heldProof = hookReconcile.pendingBirthProof()
  }: { hermesOnly?: boolean; heldProof?: Promise<void> | null } = {}): Promise<void> {
    const generation = hermesOnly ? this.reconciliationGeneration : ++this.reconciliationGeneration
    const run = () =>
      hookReconcile.runManagedHookReconcile({
        owner: this,
        store: this.store,
        hermesOnly,
        heldProof,
        isCurrent: () => generation === this.reconciliationGeneration
      })
    const reconciliation = this.reconciliationTail.then(() =>
      heldProof ? heldProof.then(run) : run()
    )
    this.reconciliationTail = reconciliation.catch(() => {})
    return reconciliation
  }
}
