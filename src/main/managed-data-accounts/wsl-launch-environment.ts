import { lstat } from 'node:fs/promises'
import { dirname, join, posix } from 'node:path'
import {
  isNativeCliAccountProvider,
  type ManagedDataAccountProvider
} from '../../shared/agent-accounts/managed-account-types'
import { SYSTEM_DATA_ACCOUNT_RESUME_ID } from '../../shared/agent-launch/environment/managed-data-account-resume'
import { isDefinitiveAbsence } from '../../shared/errors/definitive-filesystem-absence'
import { windowsDrivePathToLinux, wslUncPathToLinux } from '../../shared/file-access/wsl-paths'
import {
  openLocalRegularFile,
  readLocalFileBounded
} from '../filesystem/local-file-io/local-regular-file-read'
import { getWslHomeAsync, listWslDistrosAsync } from '../wsl/discovery/distro-catalog'
import { assertServiceProfile } from './api-service-profile'
import { accountProfileFiles } from './native-cli-credentials'
import { accountDataEnvironment } from './managed-data-account-inline-auth-baselines'
import { managedDataAccountsStateSchema } from './managed-data-account-state-file'

async function isProfileFile(path: string): Promise<boolean> {
  const file = await lstat(path)
  return file.isFile() && file.nlink === 1
}

async function readWslProfiles(root: string) {
  const path = join(root, 'accounts.json')
  try {
    for (const directory of [dirname(dirname(root)), dirname(root), root]) {
      if (!(await lstat(directory)).isDirectory()) {
        throw new Error('Invalid WSL account directory.')
      }
    }
    if (!(await isProfileFile(path))) {
      throw new Error('Invalid WSL account metadata.')
    }
    const { handle, stats } = await openLocalRegularFile(path)
    try {
      const contents = await readLocalFileBounded(handle, 1024 * 1024, stats.size)
      return managedDataAccountsStateSchema.parse(JSON.parse(contents.toString('utf8')))
    } finally {
      await handle.close()
    }
  } catch (error) {
    if (isDefinitiveAbsence(error)) {
      return null
    }
    throw new Error('Could not read WSL account selection.')
  }
}

export async function wslAccountLaunchEnvironment(
  provider: ManagedDataAccountProvider,
  requestedAccountId: string | undefined,
  wslDistro?: string | null
): Promise<Record<string, string>> {
  if (process.platform !== 'win32' || requestedAccountId === SYSTEM_DATA_ACCOUNT_RESUME_ID) {
    return {}
  }
  const distro = wslDistro?.trim() || (await listWslDistrosAsync())[0]
  const home = distro && (await getWslHomeAsync(distro))
  const linuxHome = home && (wslUncPathToLinux(home, distro) ?? windowsDrivePathToLinux(home))
  if (!home || !linuxHome?.startsWith('/') || posix.normalize(linuxHome) !== linuxHome) {
    throw new Error('Could not resolve the WSL account home.')
  }
  const relative = posix.join('.mio', 'managed-data-accounts', provider)
  const root = join(home, relative)
  const state = await readWslProfiles(root)
  if (!state) {
    return {}
  }
  const active =
    state.accounts.find((account) => account.id === requestedAccountId) ??
    state.accounts.find((account) => account.id === state.activeAccountId)
  if (!active) {
    if (state.activeAccountId) {
      throw new Error('The selected WSL account is missing.')
    }
    return {}
  }
  if (active.needsSignIn) {
    throw new Error('Sign in again before launching this account.')
  }
  const id = active.id.toLowerCase()
  if (!(await lstat(join(root, id))).isDirectory()) {
    throw new Error('Invalid WSL account directory.')
  }
  if (provider !== 'opencode') {
    const profile = join(root, id, isNativeCliAccountProvider(provider) ? 'home' : 'data')
    const { directory, files } = accountProfileFiles(
      provider,
      profile,
      active.credentialKind === 'api'
    )
    if (
      !(await lstat(profile)).isDirectory() ||
      (directory !== profile && !(await lstat(directory)).isDirectory())
    ) {
      throw new Error('Invalid WSL account directory.')
    }
    for (const file of files) {
      const path = join(directory, file)
      if (!(await isProfileFile(path))) {
        throw new Error('Invalid WSL account file.')
      }
      await assertServiceProfile(path, active, true)
    }
  }
  const directory = posix.join(linuxHome, relative, id)
  const environment = accountDataEnvironment(provider, directory, posix.join)
  if (provider === 'opencode' && active.openCodeProvider) {
    if (!(await isProfileFile(join(root, id, 'opencode.json')))) {
      throw new Error('Invalid WSL OpenCode provider.')
    }
    await assertServiceProfile(join(root, id, 'opencode.json'), active, true)
    environment.OPENCODE_CONFIG = posix.join(directory, 'opencode.json')
  }
  return environment
}
