import { lstat, mkdir, realpath } from 'node:fs/promises'
import module from 'node:module'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join } from 'node:path'
import {
  isPathInsideOrEqual,
  isWindowsAbsolutePathLike
} from '../../../shared/file-access/cross-platform-path'
import { MIOD_MANAGED_ACTIVATION_ROOT_ENV } from '../../../shared/remote-runtime/serve-supervisor/miod-managed-launch-env'
import { isSafeOwnedDirectory } from '../../../shared/secure-storage/owned-private-directory'
import { MIOD_BUNDLED_LAUNCHER_ENV } from './miod-bundled-runtime'

export const MIOD_COMPILE_CACHE_DIRNAME = '.miod-compile-cache'

type CompileCacheModule = {
  enableCompileCache?: (directory: string) => unknown
  getCompileCacheDir?: () => string | undefined
}

function desktopCacheRoot(env: NodeJS.ProcessEnv): string | undefined {
  if (process.platform === 'win32') {
    const local = env.LOCALAPPDATA
    return local && isWindowsAbsolutePathLike(local) ? local : undefined
  }
  if (process.platform === 'darwin') {
    return join(homedir(), 'Library', 'Caches')
  }
  return env.XDG_CACHE_HOME || join(homedir(), '.cache')
}

async function desktopCompileCacheDirectory(
  slotDirectory: string,
  env: NodeJS.ProcessEnv
): Promise<string | null> {
  if (
    env.MIO_TAURI_PACKAGED !== '1' ||
    env.MIO_TAURI_DESKTOP_LAUNCHER !== '1' ||
    env[MIOD_BUNDLED_LAUNCHER_ENV] !== '1' ||
    typeof process.send !== 'function' ||
    env.NODE_COMPILE_CACHE !== undefined ||
    env.NODE_DISABLE_COMPILE_CACHE !== undefined ||
    !env.MIO_USER_DATA ||
    !isAbsolute(env.MIO_USER_DATA)
  ) {
    return null
  }
  const root = desktopCacheRoot(env)
  if (!root || !isAbsolute(root)) {
    return null
  }
  const parent = await realpath(root)
  const directory = join(parent, MIOD_COMPILE_CACHE_DIRNAME)
  if (isPathInsideOrEqual(dirname(slotDirectory), directory)) {
    return null
  }
  if (process.getuid) {
    const stats = await lstat(parent)
    if (stats.uid !== process.getuid() || (stats.mode & 0o022) !== 0) {
      return null
    }
  }
  await mkdir(directory, { recursive: true, mode: 0o700 })
  return isSafeOwnedDirectory(await lstat(directory)) ? directory : null
}

export async function enableMiodCompileCache(
  slotDirectory: string,
  env: NodeJS.ProcessEnv = process.env,
  api: CompileCacheModule = module
): Promise<void> {
  if (typeof api.enableCompileCache !== 'function') {
    return
  }
  try {
    const directory = env[MIOD_MANAGED_ACTIVATION_ROOT_ENV]
      ? join(slotDirectory, MIOD_COMPILE_CACHE_DIRNAME)
      : await desktopCompileCacheDirectory(slotDirectory, env)
    if (directory) {
      api.enableCompileCache(directory)
    }
  } catch {
    // Unwritable slots or older runtimes compile without a cache.
  }
}

/** Disposable children only: user-process descendants must not inherit slot cache paths. */
export function miodCompileCacheEnv(
  slotDirectory: string,
  api: CompileCacheModule = module,
  env: NodeJS.ProcessEnv = process.env
): Record<string, string> {
  // Preserve operator-specified caches on unmanaged hosts.
  const enabled =
    Boolean(env[MIOD_MANAGED_ACTIVATION_ROOT_ENV]) &&
    typeof api.getCompileCacheDir === 'function' &&
    Boolean(api.getCompileCacheDir())
  return enabled ? { NODE_COMPILE_CACHE: join(slotDirectory, MIOD_COMPILE_CACHE_DIRNAME) } : {}
}
