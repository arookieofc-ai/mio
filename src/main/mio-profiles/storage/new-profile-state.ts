import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { getDefaultPersistedState } from '../../../shared/mio-profiles/constants'
import type { GlobalSettings } from '../../../shared/settings/global-settings-types'
import { createInitialHomeWorkspaceState } from '../../persistence/loading-store/profile-loading/initial-home-workspace'
import { LoadedCohortMigrationOperations } from '../../persistence/loading-store/profile-loading/loaded-cohort-migrations'
import { acquireProfileStateRuntimeAdmission } from '../../persistence/profile-state/access/profile-state-access'
import '../../persistence/profile-state/database/profile-state-database'
import { isSqliteAvailable } from '../../sqlite/sync-database'
import { migrateProfileStateToSqlite } from '../../persistence/profile-state/startup/profile-state-migration'
import {
  getMioProfileDataFile,
  getMioProfileStateDatabaseFile,
  getProfileUserDataPath
} from '../profile-storage-paths'

export function initializeNewMioProfileState(
  profileId: string,
  telemetry: GlobalSettings['telemetry'],
  userDataPath = getProfileUserDataPath(),
  creator?: Pick<GlobalSettings, 'agentDefaultSurface'>
): void {
  if (!isSqliteAvailable()) {
    throw new Error('Creating profile state requires the bundled Mio runtime.')
  }
  const admission = acquireProfileStateRuntimeAdmission(userDataPath)
  try {
    const dataFile = getMioProfileDataFile(profileId, userDataPath)
    const databaseFile = getMioProfileStateDatabaseFile(profileId, userDataPath)
    if (existsSync(dataFile) || existsSync(databaseFile)) {
      return
    }
    const defaults = getDefaultPersistedState(homedir())
    const cohorts = new LoadedCohortMigrationOperations({ loadNeedsSave: false })
    // Inherited consent belongs to an install that already existed, so its milestone cohort is not fresh.
    const seeded = cohorts.migrateCohortSeeds(
      telemetry
        ? cohorts.migrateTelemetry(
            {
              ...defaults,
              settings: {
                ...defaults.settings,
                telemetry: { ...telemetry, protectedMilestones: { installCohort: 'existing' } }
              }
            },
            true
          )
        : cohorts.migrateTelemetry(defaults, false),
      false
    )
    // Existing users keep their Chat or Terminal default in each profile they create.
    const initial = creator?.agentDefaultSurface
      ? {
          ...seeded,
          settings: { ...seeded.settings, agentDefaultSurface: creator.agentDefaultSurface }
        }
      : seeded
    const initialState = createInitialHomeWorkspaceState(initial)
    const migrated = migrateProfileStateToSqlite({
      dataFile,
      databaseFile,
      profileId,
      expectedLegacyJson: undefined,
      serializedState: JSON.stringify({
        ...initialState,
        chatUiLaunchTipAudience: cohorts.captureChatUiLaunchTipAudience(undefined)
      })
    })
    migrated.authority.close()
  } finally {
    admission.release()
  }
}
