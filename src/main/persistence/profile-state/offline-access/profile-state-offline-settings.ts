import { agentHookMasterPatch } from '../../../../shared/agent-hook-listener/configuration/agent-status-hooks-setting'
import { parseAgentHookAdmission } from '../../../../shared/agent-hook-listener/configuration/agent-hook-consent'
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { isDefinitiveAbsence } from '../../../../shared/errors/definitive-filesystem-absence'
import type { PersistedState } from '../../../../shared/mio-profiles/persisted-state-types'
import type { GlobalSettings } from '../../../../shared/settings/global-settings-types'
import { getDefaultPersistedState } from '../../../../shared/mio-profiles/constants'
import { normalizeDisabledTuiAgents } from '../../../../shared/agent-launch/catalog/tui-agent-selection'
import { profileStateJsonMatchesAcceptance } from '../documents/profile-state-documents'
import { isRecord, parseProfileStateRoot } from '../documents/profile-state-document-validation'
import {
  openProfileStateDatabase,
  openProfileStateDatabaseReadOnly
} from '../database/profile-state-database'
import { isSqliteAvailable as isProfileStateSqliteAvailable } from '../../../sqlite/sync-database'
import {
  readProfileStateDomains,
  readProfileStateDomainsWithRevisionFromDatabase
} from '../documents/profile-state-domain-reader'
import { writeProfileStateDomain } from '../documents/profile-state-domain-writes'
import { assertProfileStateCanInitialize } from '../recovery/profile-state-recovery-required'
import { classifyProfileStateStorage } from '../database/profile-state-storage-classification'
import { migrateProfileStateToSqlite } from '../startup/profile-state-migration'
import { ensureProfileStateAuthorityMarker } from '../database/profile-state-authority-marker'

export type ProfileStateOfflineLocation = {
  dataFile: string
  databaseFile: string
  profileId: string
}

export type AgentHookSettings = Pick<
  GlobalSettings,
  'agentStatusHooksEnabled' | 'disabledTuiAgents' | 'agentHookAdmission'
>

export type AgentHookSettingsUpdate = {
  settings: Pick<GlobalSettings, 'agentCmdOverrides' | 'disabledTuiAgents'>
  settingsPath: string
}

/** The file the reader below takes settings from. */
export function resolveAgentHookSettingsPath(location: ProfileStateOfflineLocation): string {
  const classification = classifyProfileStateStorage(location.dataFile, location.databaseFile)
  return classification === 'json-only' || classification === 'neither'
    ? location.dataFile
    : location.databaseFile
}

/** JSON-only profiles must not create SQLite while reading settings. */
export function readAgentHookSettingsFromProfileState(
  location: ProfileStateOfflineLocation
): AgentHookSettings {
  const classification = classifyProfileStateStorage(location.dataFile, location.databaseFile)
  if (classification === 'json-only' || classification === 'neither') {
    assertProfileStateCanInitialize(location)
    return readAgentHookSettingsFromJson(location.dataFile)
  }

  assertSqliteCapability()
  assertAcceptedLegacyJson(location, classification)
  const result = readProfileStateDomains(location.databaseFile, location.profileId, ['settings'])
  if (result.kind === 'unreadable') {
    throw result.error
  }
  return readAgentHookSettingsFromSettingsValue(result.values.get('settings'))
}

/** Fence the snapshot revision under BEGIN IMMEDIATE so intervening runtime writes conflict. */
export function updateAgentHookSettingsInProfileState(
  location: ProfileStateOfflineLocation,
  enabled: boolean
): AgentHookSettingsUpdate {
  const classification = classifyProfileStateStorage(location.dataFile, location.databaseFile)
  if (classification === 'json-only' || classification === 'neither') {
    throw new Error('SQLite profile state is not established for this profile')
  }

  assertSqliteCapability()
  assertAcceptedLegacyJson(location, classification)
  const opened = openProfileStateDatabase(location.databaseFile, location.profileId)
  try {
    ensureProfileStateAuthorityMarker(location.databaseFile)
    const domains = readProfileStateDomainsWithRevisionFromDatabase(opened.db, ['settings'])
    if (domains.kind === 'unreadable') {
      throw domains.error
    }
    const persistedSettings = domains.values.get('settings')
    const {
      uiLanguagePortugueseMigrationApplied: _migrationApplied,
      nestedWorkerMaxDepthDefaultedToFour: _depthMigrated,
      nativeChatAutoContinueAfterUsageLimitDefaultedOn: _autoContinueMigrated,
      agentLaunchChoices: _launchChoices,
      artifactSharingEnabled: _artifactSharingEnabled,
      // The loader derives this from the profile cohort; a missing key must stay missing here.
      floatingTerminalDefaultedForAllUsers: _floatingTerminalDefaulted,
      floatingTerminalEnabled: _floatingTerminalEnabled,
      ...settingsDefaults
    } = getDefaultPersistedState(homedir()).settings
    const cohortSeeds =
      domains.revision === 0 && persistedSettings === undefined
        ? { floatingWorkspaceInSettings: false }
        : {}
    const settings = {
      ...settingsDefaults,
      ...cohortSeeds,
      ...(isRecord(persistedSettings) ? persistedSettings : {}),
      ...agentHookMasterPatch(
        isRecord(persistedSettings) ? persistedSettings.agentHookAdmission : undefined,
        enabled
      )
    }
    writeProfileStateDomain(opened.db, {
      domain: 'settings',
      payload: JSON.stringify(settings),
      expectedRevision: domains.revision
    })
    return {
      settingsPath: location.databaseFile,
      settings: projectAgentHookSettings(settings)
    }
  } finally {
    opened.db.close()
  }
}

/** Caller retains maintenance ownership through import and fenced update. */
export function updateAgentHookSettingsFromProfileState(
  location: ProfileStateOfflineLocation,
  enabled: boolean
): AgentHookSettingsUpdate {
  const classification = classifyProfileStateStorage(location.dataFile, location.databaseFile)
  if (classification === 'json-only' || classification === 'neither') {
    assertProfileStateCanInitialize(location)
    assertOfflineProfileStateMutationRuntime()
    let rawJson: string | undefined
    try {
      rawJson = readFileSync(location.dataFile, 'utf8')
    } catch (error) {
      if (!isDefinitiveAbsence(error)) {
        throw error
      }
    }
    const migrated = migrateProfileStateToSqlite({
      ...location,
      expectedLegacyJson: rawJson,
      serializedState: rawJson ?? JSON.stringify(newOfflineProfileState())
    })
    migrated.authority.close()
  }
  return updateAgentHookSettingsInProfileState(location, enabled)
}

export function assertOfflineProfileStateMutationRuntime(): void {
  if (!isProfileStateSqliteAvailable()) {
    throw new Error(
      'Changing agent hooks offline requires the bundled Mio CLI. Run that launcher, or start Mio and retry this command.'
    )
  }
}

function projectAgentHookSettings(
  settings: AgentHookSettingsUpdate['settings']
): AgentHookSettingsUpdate['settings'] {
  return {
    agentCmdOverrides: isRecord(settings.agentCmdOverrides)
      ? Object.fromEntries(
          Object.entries(settings.agentCmdOverrides).filter(
            ([, value]) => typeof value === 'string'
          )
        )
      : {},
    disabledTuiAgents: Array.isArray(settings.disabledTuiAgents)
      ? settings.disabledTuiAgents.filter((value) => typeof value === 'string')
      : []
  }
}

function assertSqliteCapability(): void {
  if (!isProfileStateSqliteAvailable()) {
    throw new Error('SQLite profile state is present but this runtime cannot validate it')
  }
}

function assertAcceptedLegacyJson(
  location: ProfileStateOfflineLocation,
  classification: 'sqlite-only' | 'both'
): void {
  if (classification === 'sqlite-only') {
    if (!existsSync(location.databaseFile)) {
      throw new Error('SQLite profile state has an orphaned database sidecar')
    }
    return
  }

  const rawJson = readFileSync(location.dataFile, 'utf8')
  const opened = openProfileStateDatabaseReadOnly(location.databaseFile, location.profileId)
  try {
    if (!profileStateJsonMatchesAcceptance(opened.db, rawJson)) {
      throw new Error(
        'Profile state has both JSON and SQLite storage without a matching acceptance marker'
      )
    }
  } finally {
    opened.db.close()
  }
}

function readAgentHookSettingsFromJson(dataFile: string): AgentHookSettings {
  let rawJson: string | undefined
  try {
    rawJson = readFileSync(dataFile, 'utf8')
  } catch (error) {
    if (!isDefinitiveAbsence(error)) {
      throw error
    }
  }
  const settings =
    rawJson !== undefined
      ? parseProfileStateRoot(rawJson).settings
      : getDefaultPersistedState(homedir()).settings
  return readAgentHookSettingsFromSettingsValue(settings)
}

function readAgentHookSettingsFromSettingsValue(value: unknown): AgentHookSettings {
  const settings = isRecord(value) ? value : {}
  const admission = parseAgentHookAdmission(
    settings.agentHookAdmission,
    settings.agentStatusHooksEnabled !== false
  )
  return {
    ...(admission ? { agentHookAdmission: admission } : {}),
    agentStatusHooksEnabled: settings.agentStatusHooksEnabled !== false,
    disabledTuiAgents: normalizeDisabledTuiAgents(settings.disabledTuiAgents)
  }
}

/** Seeds what the first load would for a new profile; once saved, a missing key reads as existing. */
function newOfflineProfileState(): PersistedState {
  const defaults = getDefaultPersistedState(homedir())
  return {
    ...defaults,
    settings: {
      ...defaults.settings,
      nativeChatMarkNewMessages: false,
      floatingWorkspaceInSettings: false
    }
  }
}
