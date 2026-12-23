import { emptyOrcaImportAppliedCounts } from '../../../../../shared/orca-import/orca-import-applied-counts'
import { translate } from '@/i18n/i18n'
import type {
  KeybindingOverrides,
  KeybindingPlatform
} from '../../../../../shared/keybindings/types'
import { getDefaultUIState } from '../../../../../shared/mio-profiles/constants'
import type { PersistedUIState } from '../../../../../shared/mio-profiles/persisted-ui-state-types'
import type {
  OrcaImportApplyArgs,
  OrcaImportApplyResult,
  OrcaImportClientKeybindings,
  OrcaImportInspectArgs,
  OrcaImportPreview
} from '../../../../../shared/orca-import/orca-import-types'
import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import { callRuntimeResult } from '../../runtime/client/web-runtime-calls'
import { requireActiveEnvironmentOrNull } from '../../runtime/client/web-runtime-session'
import {
  getWebKeybindingSnapshot,
  notifyWebKeybindingListeners,
  readWebKeybindingDocument
} from '../keybindings/web-keybindings-api'
import type { WebKeybindingDocument } from '../keybindings/web-keybinding-normalization'
import {
  KEYBINDINGS_STORAGE_KEY,
  SETTINGS_STORAGE_KEY,
  UI_STORAGE_KEY,
  readJson,
  writeJson
} from '../web-storage'
import {
  retainOriginalWebChatSetting,
  stripRetiredWebChatSettings
} from './web-preference-normalization'
import * as agentCliUpdateSettings from './web-agent-cli-update-settings'
import { mergeWebUIState } from './web-ui-state'

export const ORCA_AUTO_IMPORT_STORAGE_KEY = 'mio.web.orcaAutoImport.v1'
const ACTIVE_RUNTIME_ENVIRONMENT_ID_KEY = 'activeRuntimeEnvironmentId' as const

const KEYBINDING_PLATFORMS: readonly KeybindingPlatform[] = ['darwin', 'linux', 'win32']

function isJsonRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function hasStoredUserSettings(rawSettingsJson: string | null): boolean {
  if (!rawSettingsJson) {
    return false
  }
  try {
    const parsed: unknown = JSON.parse(rawSettingsJson)
    if (!isJsonRecord(parsed)) {
      return false
    }
    return Object.keys(parsed).some((key) => key !== ACTIVE_RUNTIME_ENVIRONMENT_ID_KEY)
  } catch {
    return false
  }
}

function mergeClientKeybindings(imported: OrcaImportClientKeybindings): void {
  const existing = readWebKeybindingDocument()
  const nextPlatforms: Partial<Record<KeybindingPlatform, KeybindingOverrides>> = {}
  for (const platform of KEYBINDING_PLATFORMS) {
    nextPlatforms[platform] = {
      ...existing.platforms[platform],
      ...imported.platforms[platform]
    }
  }
  const nextDoc: WebKeybindingDocument = {
    version: 1,
    keybindings: {
      ...existing.keybindings,
      ...imported.keybindings
    },
    platforms: nextPlatforms
  }
  writeJson(KEYBINDINGS_STORAGE_KEY, nextDoc)
  notifyWebKeybindingListeners(getWebKeybindingSnapshot())
}

function mergeImportedClientSettings(imported: Partial<GlobalSettings>): void {
  const stored = readJson<Partial<GlobalSettings>>(SETTINGS_STORAGE_KEY, {})
  const sanitized = stripRetiredWebChatSettings(imported)
  Reflect.deleteProperty(sanitized, ACTIVE_RUNTIME_ENVIRONMENT_ID_KEY)
  delete sanitized.nativeChatAutoContinueAfterUsageLimit
  agentCliUpdateSettings.stripHostScoped(sanitized)
  const merged: Partial<GlobalSettings> = {
    ...stored,
    ...sanitized,
    ...(stored.notifications && sanitized.notifications
      ? { notifications: { ...stored.notifications, ...sanitized.notifications } }
      : {}),
    ...(stored.githubProjects && sanitized.githubProjects
      ? { githubProjects: { ...stored.githubProjects, ...sanitized.githubProjects } }
      : {}),
    ...(stored.voice && sanitized.voice ? { voice: { ...stored.voice, ...sanitized.voice } } : {}),
    ...('autoRenameBranchFromWork' in sanitized
      ? { autoRenameBranchFromWorkDefaultedOn: true }
      : {}),
    ...('terminalCursorStyle' in sanitized ? { terminalCursorStyleDefaultedToBlock: true } : {})
  }
  const durable = retainOriginalWebChatSetting(merged, stored)
  delete durable.nativeChatAutoContinueAfterUsageLimit
  agentCliUpdateSettings.stripHostScoped(durable)
  writeJson(SETTINGS_STORAGE_KEY, durable)
}

function mergeImportedClientUI(imported: Partial<PersistedUIState>): void {
  const storedUI = readJson<Partial<PersistedUIState>>(UI_STORAGE_KEY, {})
  const baseUI = mergeWebUIState(getDefaultUIState(), storedUI)
  writeJson(UI_STORAGE_KEY, mergeWebUIState(baseUI, imported))
}

export function applyOrcaImportedClientState(result: OrcaImportApplyResult): void {
  if (result.clientSettings) {
    mergeImportedClientSettings(result.clientSettings)
  }
  if (result.clientUI) {
    mergeImportedClientUI(result.clientUI)
  }
  if (result.clientKeybindings) {
    mergeClientKeybindings(result.clientKeybindings)
  }
}

export async function inspectWebOrcaImport(
  args?: OrcaImportInspectArgs
): Promise<OrcaImportPreview> {
  if (!requireActiveEnvironmentOrNull()) {
    return {
      found: false,
      sourceDir: args?.sourceDir ?? '',
      defaultSourceDir: '',
      isCustomSourceDir: Boolean(args?.sourceDir),
      profiles: [],
      selectedProfileId: null,
      storageKind: 'none',
      keybindingsPath: null,
      available: {
        settings: false,
        ui: false,
        keybindings: false,
        keybindingOverrideCount: 0,
        workspaces: false,
        repoCount: 0,
        folderWorkspaceCount: 0,
        projectGroupCount: 0,
        worktreeMetaCount: 0,
        sshTargets: false,
        sshTargetCount: 0
      },
      currentMioProfileEmpty: false,
      error: translate('settings.orcaImport.runtimeUnavailable', 'Local runtime is unavailable.')
    }
  }
  return await callRuntimeResult<OrcaImportPreview>('orcaImport.inspect', args ?? undefined, 20_000)
}

export async function applyWebOrcaImport(
  args: OrcaImportApplyArgs
): Promise<OrcaImportApplyResult> {
  if (!requireActiveEnvironmentOrNull()) {
    return {
      ok: false,
      sourceDir: args.sourceDir ?? '',
      profileId: args.profileId ?? '',
      applied: emptyOrcaImportAppliedCounts(),
      error: translate('settings.orcaImport.runtimeUnavailable', 'Local runtime is unavailable.')
    }
  }
  const result = await callRuntimeResult<OrcaImportApplyResult>('orcaImport.apply', args, 30_000)
  if (result.ok) {
    applyOrcaImportedClientState(result)
  }
  return result
}

export async function runFirstRunOrcaAutoImport(
  hadUserSettingsBeforeBootstrap: boolean
): Promise<void> {
  if (
    hadUserSettingsBeforeBootstrap ||
    window.localStorage.getItem(ORCA_AUTO_IMPORT_STORAGE_KEY) !== null
  ) {
    return
  }
  try {
    const preview = await inspectWebOrcaImport()
    if (preview.error) {
      return
    }
    const hasImportableCategory =
      preview.available.settings ||
      preview.available.ui ||
      preview.available.keybindings ||
      preview.available.workspaces ||
      preview.available.sshTargets
    if (preview.found && preview.currentMioProfileEmpty && hasImportableCategory) {
      const result = await applyWebOrcaImport({
        sourceDir: preview.sourceDir,
        ...(preview.selectedProfileId ? { profileId: preview.selectedProfileId } : {}),
        categories: {
          settings: preview.available.settings,
          ui: preview.available.ui,
          keybindings: preview.available.keybindings,
          workspaces: preview.available.workspaces,
          sshTargets: preview.available.sshTargets
        }
      })
      if (!result.ok) {
        return
      }
      writeJson(ORCA_AUTO_IMPORT_STORAGE_KEY, {
        status: 'imported',
        importedAt: Date.now(),
        sourceDir: result.sourceDir,
        profileId: result.profileId
      })
      return
    }
    writeJson(ORCA_AUTO_IMPORT_STORAGE_KEY, {
      status: 'skipped',
      checkedAt: Date.now()
    })
  } catch (error) {
    console.warn('[orca-import] First-run auto-import skipped:', error)
  }
}
