import type { PreloadApi } from '../../../../../shared/desktop-api/api-types'
import { legacyMatchTerminalSidebarWrite } from '../../../../../shared/plugins/appearance/plugin-theme-settings'
import {
  computerAwakeSettingsForMode,
  normalizeComputerAwakeMode
} from '../../../../../shared/app-lifecycle/computer-awake-mode'
import { normalizeTerminalCursorStyleDefault } from '../../../../../shared/terminal/appearance/terminal-cursor-style-settings'
import { mergeSettings, stripRetiredWebChatSettings } from './web-preference-normalization'
import * as agentCliUpdateSettings from './web-agent-cli-update-settings'
import {
  getRuntimeBackedStoredSettings,
  getStoredSettings,
  settingsForActiveVisibilityOwner,
  syncRuntimeBackedSettings,
  updateRuntimePRBotAuthorOverride,
  writeStoredSettings,
  type WebSettingsApi
} from './web-preferences-store'
import { writeLocalPortableSettings } from './web-portable-settings'
import { applyWebOrcaImport, inspectWebOrcaImport } from './web-orca-import-api'

import {
  requireActiveEnvironmentOrNull,
  resolveEnvironment,
  webRuntimeState
} from '../../runtime/client/web-runtime-session'
import { callEnvironmentEnvelope } from '../../runtime/client/web-runtime-calls'
import { unwrapRuntimeRpcResult } from '../../../runtime/rpc/calls/runtime-rpc-result'
import { getLocalProxyRuntimeEnvironmentId } from '../../../../../shared/execution-host/local-proxy-runtime-environment'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../../shared/execution-host/execution-host'
import { onAgentHooksChanged as onAgentHooksChangedWindowEvent } from '../../../lib/agent-hooks-changed-window-event'
import type { AgentHookInstallStatus } from '../../../../../shared/agent-hook-listener/configuration/agent-hook-types'
import type { AgentHookRowState } from '../../../../../shared/desktop-api/api/preferences/settings-api'
import { noopUnsubscribe } from '../web-storage'
import { createTauriNativeAgentAwakeApi } from '../../tauri-native-agent-awake-api'
import { syncTauriMinimizeToTray } from '../../tauri-native-tray-close'
import { isTauriNativeHost } from '../../tauri-native-host'
import { isTauriLocalRuntimeEnvironmentId } from '../../tauri-runtime-startup'
import type { SettingsFileStatus } from '../../../../../shared/settings/settings-file/settings-file-types'
import { onSettingsFileChanged } from '@/lib/settings-file-changed-window-event'

async function callLocalSettingsRpc<TResult>(
  method: string,
  params: unknown,
  timeoutMs: number
): Promise<TResult> {
  const environmentId = getLocalProxyRuntimeEnvironmentId()
  if (!environmentId) {
    throw new Error('The local runtime is not available.')
  }
  return unwrapRuntimeRpcResult(
    await callEnvironmentEnvelope<TResult>(environmentId, method, params, timeoutMs)
  )
}

export function createWebSettingsApi(): Pick<Partial<PreloadApi>, 'agentAwake'> & {
  settings: Partial<WebSettingsApi>
} {
  return {
    settings: {
      get: async () => getRuntimeBackedStoredSettings(),
      // Why: localStorage-backed settings are synchronous, so the pre-hydration kill-switch read works the same as desktop.
      getSync: () => settingsForActiveVisibilityOwner(getStoredSettings()),
      set: async (updates) => {
        const sanitizedUpdates = stripRetiredWebChatSettings(updates)
        const runtimeEnvironment = requireActiveEnvironmentOrNull()
        // File ownership is main's; it must never be written to this window's storage or sent host-side.
        delete sanitizedUpdates.settingsFileState
        delete sanitizedUpdates.activeRuntimeEnvironmentId
        if (
          'worktreeVisibilityDefaults' in sanitizedUpdates &&
          runtimeEnvironment &&
          runtimeEnvironment.id !== webRuntimeState.worktreeVisibilityDefaultsRuntimeEnvironmentId
        ) {
          delete sanitizedUpdates.worktreeVisibilityDefaults
        }
        if ('worktreeVisibilityDefaults' in sanitizedUpdates) {
          sanitizedUpdates.worktreeVisibilityDefaults = {
            ...settingsForActiveVisibilityOwner(getStoredSettings()).worktreeVisibilityDefaults,
            ...sanitizedUpdates.worktreeVisibilityDefaults
          }
        }
        if ('computerAwakeMode' in sanitizedUpdates) {
          Object.assign(
            sanitizedUpdates,
            computerAwakeSettingsForMode(
              normalizeComputerAwakeMode(
                sanitizedUpdates.computerAwakeMode,
                sanitizedUpdates.keepComputerAwakeWhileAgentsRun
              )
            )
          )
        } else if ('keepComputerAwakeWhileAgentsRun' in sanitizedUpdates) {
          Object.assign(
            sanitizedUpdates,
            computerAwakeSettingsForMode(
              sanitizedUpdates.keepComputerAwakeWhileAgentsRun ? 'auto' : 'off'
            )
          )
        }
        if ('autoRenameBranchFromWorkDefaultedOn' in sanitizedUpdates) {
          sanitizedUpdates.autoRenameBranchFromWorkDefaultedOn = true
        }
        if ('terminalCursorStyle' in sanitizedUpdates) {
          Object.assign(
            sanitizedUpdates,
            normalizeTerminalCursorStyleDefault(
              { terminalCursorStyle: sanitizedUpdates.terminalCursorStyle },
              { preserveExplicitValue: true }
            )
          )
        }
        const stored = getStoredSettings()
        Object.assign(sanitizedUpdates, legacyMatchTerminalSidebarWrite(stored, sanitizedUpdates))
        const localUpdates = { ...sanitizedUpdates }
        delete localUpdates.nativeChatAutoContinueAfterUsageLimit
        agentCliUpdateSettings.stripHostScoped(localUpdates)
        if (runtimeEnvironment) {
          delete localUpdates.worktreeVisibilityDefaults
        }
        const next = mergeSettings(stored, localUpdates, {
          preserveAutoRenameBranchFromWorkUpdate: 'autoRenameBranchFromWork' in sanitizedUpdates
        })
        writeStoredSettings(next)
        if (isTauriNativeHost()) {
          // The desktop's settings.json decides these; a local copy would drift from the file.
          const portable = await writeLocalPortableSettings(
            runtimeEnvironment?.id,
            localUpdates
          ).catch(() => null)
          if (portable) {
            writeStoredSettings(mergeSettings(getStoredSettings(), portable.settings))
          }
        }
        if ('minimizeToTrayOnClose' in sanitizedUpdates) {
          void syncTauriMinimizeToTray(sanitizedUpdates.minimizeToTrayOnClose === true)
        }
        return settingsForActiveVisibilityOwner(await syncRuntimeBackedSettings(sanitizedUpdates))
      },
      getFileStatus: async (args) => {
        if (!isTauriNativeHost() || !getLocalProxyRuntimeEnvironmentId()) {
          return null
        }
        const result = await callLocalSettingsRpc<SettingsFileStatus | null>(
          'settings.getFileStatus',
          args,
          15_000
        )
        return result
      },
      onFileStatusChanged: (callback) =>
        isTauriNativeHost() && getLocalProxyRuntimeEnvironmentId()
          ? onSettingsFileChanged(callback)
          : noopUnsubscribe,
      setActiveRuntimeEnvironmentPreference: async ({ environmentId }) => {
        const requestedEnvironmentId = environmentId?.trim() || null
        const resolvedId = requestedEnvironmentId
          ? isTauriNativeHost()
            ? (await window.api.runtimeEnvironments.resolve({ selector: requestedEnvironmentId }))
                .id
            : resolveEnvironment(requestedEnvironmentId).id
          : null
        const activeRuntimeEnvironmentId = isTauriLocalRuntimeEnvironmentId(resolvedId)
          ? null
          : resolvedId
        const next = mergeSettings(getStoredSettings(), {
          activeRuntimeEnvironmentId
        })
        writeStoredSettings(next, activeRuntimeEnvironmentId)
        return next
      },
      updatePRBotAuthorOverride: (args) => updateRuntimePRBotAuthorOverride(args),
      // These rows are this computer's own agents, so they always reach the local runtime.
      setAgentHookEnabled: async (args) => {
        const result = await callLocalSettingsRpc<{ statuses: AgentHookInstallStatus[] }>(
          'settings.setAgentHookRow',
          args,
          60_000
        )
        return result.statuses
      },
      getAgentHookRows: async (agents) => {
        const result = await callLocalSettingsRpc<{ rows: AgentHookRowState[] }>(
          'settings.getAgentHookRows',
          { agents },
          15_000
        )
        return result.rows
      },
      onAgentHooksChanged: (callback) =>
        onAgentHooksChangedWindowEvent(callback, LOCAL_EXECUTION_HOST_ID),
      inspectOrcaImport: (args) => inspectWebOrcaImport(args),
      applyOrcaImport: (args) => applyWebOrcaImport(args),
      listFonts: () => Promise.resolve([]),
      onChanged: () => noopUnsubscribe
    },
    agentAwake: createTauriNativeAgentAwakeApi() ?? {
      getStatus: async () => {
        const settings = getStoredSettings()
        return {
          mode: normalizeComputerAwakeMode(
            settings.computerAwakeMode,
            settings.keepComputerAwakeWhileAgentsRun
          ),
          active: false
        }
      },
      onChanged: () => noopUnsubscribe
    }
  }
}
