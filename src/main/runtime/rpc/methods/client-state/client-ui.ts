import { normalizeJiraQuickFilterState } from '../../../../../shared/jira/jira-quick-filters'
import { normalizeBotFolderMirror } from '../../../../../shared/bots/bot-folder-mirror'
import { JiraQuickFilterStateParam } from '../../../../../shared/rpc-contract/jira/jira-quick-filter-params'
import {
  normalizeJiraSavedFilterState,
  mutateJiraSavedFilterState
} from '../../../../../shared/jira/jira-saved-filters'
import { JiraSavedFilterMutationParam } from '../../../../../shared/rpc-contract/jira/jira-saved-filter-params'
import {
  omitPairingLocalUiFields,
  type PairedUiState
} from '../../../../../shared/remote-runtime/pairing/pairing-local-ui-fields'
import type { PersistedUIState } from '../../../../../shared/mio-profiles/persisted-ui-state-types'
import { isWorkspaceHostScope } from '../../../../../shared/miod-migration/miod-migration-client-state-value-validation'
import { defineMethod, InvalidArgumentError, type RpcContext } from '../../core'
import { desktopWslMoves } from '../../../../wsl/moves/desktop-wsl-moves'
import { checkedAgentCliPreference } from '../host-management/agent-cli-update-preference'
import { keepSessionPicksOnBot } from '../../../../bots/bot-session-option-picks'
import { assertTeamAllowsBots, botsBlockedByTeam } from '../../../../bots/bot-team-policy'
import { withoutSendCheckedEffortPicks } from '../../../../native-chat/agent-session-wire/options/send-checked-effort-picks'
import { isHostOwnPhone } from '../../callers/host-own-phone'
import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import {
  AgentHookRowUpdate,
  AgentHookRowsQuery,
  NativeChatSessionOptionsMutation,
  PRBotAuthorOverrideUpdate,
  PortableSettingsUpdate,
  SettingsFileStatusQuery,
  SettingsUpdate
} from '../../../../../shared/rpc-contract/client-ui/client-settings-params'
import {
  FeatureInteractionIdParam,
  UiUpdate
} from '../../../../../shared/rpc-contract/client-ui/client-ui-params'
import { UiSetWorkspaceNotificationMuted } from '../../../../../shared/rpc-contract/client-ui/client-ui-notification-mute-params'
// Keep schema/PersistedUIState parity assertions in the typecheck graph so drift fails before reaching paired clients.

import { TerminalQuickCommandsUpdate } from '../../../../../shared/rpc-contract/terminal/terminal-quick-command-params'
import { AgentLaunchSettingsMutation } from '../../../../../shared/rpc-contract/agent-launch/agent-launch-settings-params'
import {
  assertTerminalQuickCommandMutationReadableForClient,
  projectTerminalQuickCommandsForClient
} from '../terminal/terminal-quick-command-client-capabilities'

function uiFmioller(
  state: PersistedUIState,
  context: Pick<RpcContext, 'clientKind' | 'pairedDeviceParentId'>
): PairedUiState & Pick<PersistedUIState, 'hideWorkspacesFromOtherDevices'> {
  const ui = omitPairingLocalUiFields(state)
  // Presence tells the phone this host shares the filter; older hosts omit it, preserving the phone's local value.
  return isHostOwnPhone(context)
    ? { ...ui, hideWorkspacesFromOtherDevices: state.hideWorkspacesFromOtherDevices === true }
    : ui
}

export const CLIENT_UI_METHODS = [
  defineMethod({
    name: 'ui.getJiraQuickFilters',
    permission: 'workspace',
    params: null,
    handler: (_params, { runtime }) =>
      normalizeJiraQuickFilterState(runtime.getUIState().jiraQuickFilterState)
  }),
  defineMethod({
    name: 'ui.setJiraQuickFilters',
    permission: 'workspace',
    params: JiraQuickFilterStateParam,
    handler: (params, { runtime }) => {
      const state = normalizeJiraQuickFilterState(params)
      runtime.updateUIState({ jiraQuickFilterState: state })
      return state
    }
  }),
  defineMethod({
    name: 'ui.getJiraSavedFilters',
    permission: 'workspace',
    params: null,
    handler: (_params, { runtime }) =>
      normalizeJiraSavedFilterState(runtime.getUIState().jiraSavedFilterState)
  }),
  defineMethod({
    name: 'ui.mutateJiraSavedFilters',
    permission: 'workspace',
    params: JiraSavedFilterMutationParam,
    handler: (params, { runtime }) => {
      const state = mutateJiraSavedFilterState(runtime.getUIState().jiraSavedFilterState, params)
      runtime.updateUIState({ jiraSavedFilterState: state })
      return state
    }
  }),
  defineMethod({
    name: 'settings.getAgentLaunch',
    permission: 'workspace',
    params: null,
    handler: (_params, { runtime }) => ({ settings: runtime.getClientAgentLaunchSettings() })
  }),
  defineMethod({
    name: 'settings.mutateAgentLaunch',
    permission: 'settings-write',
    params: AgentLaunchSettingsMutation,
    handler: async (params, { runtime }) => ({
      settings: await runtime.mutateClientAgentLaunchSettings(params)
    })
  }),
  defineMethod({
    name: 'settings.get',
    permission: 'workspace',
    params: null,
    handler: (_params, { runtime }) => ({
      settings: runtime.getClientSettings(),
      ...(botsBlockedByTeam() ? { botsBlockedByTeam: true } : {})
    })
  }),
  defineMethod({
    name: 'settings.update',
    permission: 'settings-write',
    params: SettingsUpdate,
    handler: async (params, context) => {
      const { runtime } = context
      if (params.botsEnabled !== undefined) {
        assertTeamAllowsBots()
      }
      return {
        settings: await runtime.updateClientSettings({
          ...params,
          ...checkedAgentCliPreference(context, params)
        }),
        ...(botsBlockedByTeam() ? { botsBlockedByTeam: true } : {})
      }
    }
  }),
  defineMethod({
    name: 'settings.getAgentHookRows',
    permission: 'workspace',
    params: AgentHookRowsQuery,
    handler: async (params, { runtime }) => ({
      rows: await runtime.getClientAgentHookRows(params.agents)
    })
  }),
  defineMethod({
    name: 'settings.setAgentHookRow',
    permission: 'settings-write',
    params: AgentHookRowUpdate,
    handler: async (params, { runtime }) => ({
      statuses: await runtime.setClientAgentHookRow(params)
    })
  }),
  defineMethod({
    name: 'settings.getTerminalQuickCommands',
    permission: 'workspace',
    params: null,
    // Keep command bodies (up to ~240 KB) out of unrelated settings reads over paired/relay links.
    handler: (_params, ctx) => ({
      terminalQuickCommands: projectTerminalQuickCommandsForClient(
        ctx.runtime.getClientTerminalQuickCommands(),
        ctx
      )
    })
  }),
  defineMethod({
    name: 'settings.updateTerminalQuickCommands',
    permission: 'settings-write',
    params: TerminalQuickCommandsUpdate,
    handler: (params, ctx) => {
      assertTerminalQuickCommandMutationReadableForClient(
        ctx.runtime.getClientTerminalQuickCommands(),
        params.mutation,
        ctx
      )
      return {
        terminalQuickCommands: projectTerminalQuickCommandsForClient(
          ctx.runtime.updateClientTerminalQuickCommands(params.mutation),
          ctx
        )
      }
    }
  }),
  defineMethod({
    name: 'settings.updatePRBotAuthorOverride',
    permission: 'settings-write',
    params: PRBotAuthorOverrideUpdate,
    handler: (params, { runtime }) => ({
      settings: runtime.updateClientPRBotAuthorOverride(params)
    })
  }),
  defineMethod({
    name: 'settings.mutateNativeChatSessionOptions',
    permission: 'settings-write',
    params: NativeChatSessionOptionsMutation,
    handler: async (params, { runtime }) => {
      const mutation = withoutSendCheckedEffortPicks(params)
      if (mutation.type === 'apply-picks' && mutation.picks.length === 0) {
        return { ok: true as const }
      }
      if (!(await keepSessionPicksOnBot(runtime.bots, mutation))) {
        runtime.updateClientNativeChatSessionOptions(mutation)
      }
      return { ok: true as const }
    }
  }),
  defineMethod({
    name: 'ui.get',
    permission: 'workspace',
    params: null,
    handler: (_params, context) => ({ ui: uiFmioller(context.runtime.getUIState(), context) })
  }),
  defineMethod({
    name: 'ui.set',
    permission: 'workspace',
    params: UiUpdate,
    // Keep pairing-local keys in the strict schema for older clients, then strip them here instead of rejecting their whole payload.
    handler: (params, context) => {
      const ownPhoneFilter =
        isHostOwnPhone(context) && params.hideWorkspacesFromOtherDevices !== undefined
          ? { hideWorkspacesFromOtherDevices: params.hideWorkspacesFromOtherDevices }
          : {}
      // Why: the wire schema keeps workspaceHostScope a plain string for older clients; drop unknown scopes.
      const { workspaceHostScope, ...uiUpdates } = omitPairingLocalUiFields(params)
      const localDesktopFolders =
        context.localDesktop === true && params.botSidebarFolders !== undefined
          ? { botSidebarFolders: normalizeBotFolderMirror(params.botSidebarFolders) }
          : {}
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: keys match PersistedUIState (ui-state-schema-parity-checks.ts); wider wire values such as host-id lists are not narrowed here.
      const updates = {
        ...uiUpdates,
        ...localDesktopFolders,
        ...(isWorkspaceHostScope(workspaceHostScope) ? { workspaceHostScope } : {}),
        ...ownPhoneFilter
      } as Partial<PersistedUIState>
      const moves = context.localDesktop ? desktopWslMoves(context.runtime) : null
      const current = moves?.events.filterUiUpdates(context.connectionId, updates) ?? updates
      return { ui: uiFmioller(context.runtime.updateUIState(current), context) }
    }
  }),
  defineMethod({
    name: 'ui.setWorkspaceNotificationMuted',
    permission: 'workspace',
    params: UiSetWorkspaceNotificationMuted,
    handler: ({ worktreeId, muted }, context) => {
      const next = { ...context.runtime.getUIState().notificationsMutedByWorktree }
      if (muted) {
        next[worktreeId] = true
      } else {
        delete next[worktreeId]
      }
      return {
        ui: uiFmioller(
          context.runtime.updateUIState({ notificationsMutedByWorktree: next }),
          context
        )
      }
    }
  }),
  defineMethod({
    name: 'ui.recordFeatureInteraction',
    permission: 'workspace',
    params: FeatureInteractionIdParam,
    handler: (params, context) => {
      const { id, count } = typeof params === 'string' ? { id: params, count: 1 } : params
      return { ui: uiFmioller(context.runtime.recordFeatureInteraction(id, count), context) }
    }
  }),
  defineMethod({
    name: 'settings.getFileStatus',
    permission: 'workspace',
    params: SettingsFileStatusQuery,
    // settings.json lives on this computer; a paired client or phone has no file to show.
    handler: async (params, context) => {
      if (context.localDesktop !== true) {
        throw new InvalidArgumentError('settings.json is only available in the Mio desktop app.')
      }
      return context.runtime.getClientSettingsFileStatus(params)
    }
  }),
  defineMethod({
    name: 'settings.getPortable',
    permission: 'workspace',
    params: null,
    // This window's portable preferences live in its localStorage; the file belongs to this computer.
    handler: (_params, context) => {
      if (context.localDesktop !== true) {
        throw new InvalidArgumentError(
          'Portable settings are only available in the Mio desktop app.'
        )
      }
      return context.runtime.getClientPortableSettings()
    }
  }),
  defineMethod({
    name: 'settings.updatePortable',
    permission: 'settings-write',
    params: PortableSettingsUpdate,
    handler: (params, context) => {
      if (context.localDesktop !== true) {
        throw new InvalidArgumentError(
          'Portable settings are only available in the Mio desktop app.'
        )
      }
      return context.runtime.updateClientPortableSettings(params.updates as Partial<GlobalSettings>)
    }
  })
]
