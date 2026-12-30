import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { getAppEnvironment } from '../../shared/app-lifecycle/app-environment'
import { DEFAULT_LOCAL_MIO_PROFILE_ID } from '../../shared/mio-profiles/mio-profiles'
import { SETTINGS_FILE_NAME } from '../../shared/settings/settings-file/settings-file-types'
import { getMioProfileDirectory } from '../mio-profiles/profile-storage-paths'

function defaultUserDataPath(home: string): string | null {
  if (process.platform === 'darwin') {
    return join(home, 'Library', 'Application Support', 'mio')
  }
  if (process.platform === 'win32') {
    return process.env.APPDATA ? join(process.env.APPDATA, 'mio') : null
  }
  return join(process.env.XDG_CONFIG_HOME || join(home, '.config'), 'mio')
}

/**
 * The installed app uses ~/.mio/settings.json, beside keybindings.json. Dev builds and custom data
 * folders keep their own file, so running one never edits the user's settings. So does each extra
 * Mio profile, whose settings are separate from the default profile's.
 */
export function resolveSettingsFilePath(
  userDataPath: string,
  profileId: string = DEFAULT_LOCAL_MIO_PROFILE_ID,
  home = homedir()
): string {
  if (profileId !== DEFAULT_LOCAL_MIO_PROFILE_ID) {
    return join(getMioProfileDirectory(profileId, userDataPath), SETTINGS_FILE_NAME)
  }
  if (!getAppEnvironment().isPackaged()) {
    return join(userDataPath, SETTINGS_FILE_NAME)
  }
  const installed = defaultUserDataPath(home)
  const comparable = (path: string): string =>
    process.platform === 'linux' ? resolve(path) : resolve(path).toLowerCase()
  return installed !== null && comparable(installed) === comparable(userDataPath)
    ? join(home, '.mio', SETTINGS_FILE_NAME)
    : join(userDataPath, SETTINGS_FILE_NAME)
}
