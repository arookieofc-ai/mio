import { randomUUID } from 'node:crypto'
import type { Stats } from 'node:fs'
import { access, chmod, mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import {
  hasAppImagePathEnvironment,
  resolveAppImageRuntimeIdentityAsync
} from '../../updater/linux-package/appimage-runtime-identity'
import {
  getAppImageCacheRootPath,
  isAppImageInstalledLauncherCurrent
} from '../appimage/appimage-extracted-root'
import {
  ensureAppImageStableLauncher,
  removeAppImageLegacyLiveEndpoint
} from '../appimage/appimage-stable-launcher'
import { getBundledLauncherPath } from '../packaged-assets/bundled-cli-launcher-path'
import { buildBareMioCliScript } from './linux-bare-mio-dispatcher'
import { quotePosixShellDoubleQuotedApostrophe } from '../../../shared/shell/launch/shell-argument-quoting'

const SHIM_DIR_NAME = 'linux-mio-cli-shim'

export type LinuxTerminalMioCliShimOptions = {
  userDataPath: string
  /** Test seam — defaults to the packaged resources root. */
  resourcesPath?: string | null
  /** Trusted caller override; production requires the complete AppImage runtime identity. */
  appImagePath?: string | null
  /** Test seam — defaults to $XDG_CACHE_HOME/mio/appimage. */
  appImageCacheRootPath?: string
}

// Give managed PTYs the launcher for their own app generation.
export async function ensureLinuxTerminalMioCliShimDir(
  options: LinuxTerminalMioCliShimOptions
): Promise<string | null> {
  const resourcesPath =
    options.resourcesPath === undefined ? process.resourcesPath : options.resourcesPath
  const hasExplicitAppImagePath = Object.hasOwn(options, 'appImagePath')
  const runtimeIdentity = await resolveAppImageRuntimeIdentityAsync({ resourcesPath })
  if (!hasExplicitAppImagePath && hasAppImagePathEnvironment() && !runtimeIdentity) {
    return null
  }
  const appImagePath = hasExplicitAppImagePath
    ? (options.appImagePath ?? null)
    : (runtimeIdentity?.appImagePath ?? null)
  if (appImagePath) {
    return ensureAppImageShim(options, resourcesPath ?? null, appImagePath)
  }

  if (!resourcesPath) {
    return null
  }
  const launcherPath = getBundledLauncherPath('linux', resourcesPath)
  return launcherPath && (await pathExists(launcherPath))
    ? ensureShimForLauncher(options.userDataPath, launcherPath)
    : null
}

async function ensureAppImageShim(
  options: LinuxTerminalMioCliShimOptions,
  resourcesPath: string | null,
  appImagePath: string
): Promise<string | null> {
  if (!resourcesPath) {
    return null
  }
  const cacheRootPath = options.appImageCacheRootPath ?? getAppImageCacheRootPath()
  await removeAppImageLegacyLiveEndpoint(cacheRootPath)

  const liveLauncherPath = getBundledLauncherPath('linux', resourcesPath)
  if (!liveLauncherPath || !(await pathExists(liveLauncherPath))) {
    return null
  }

  const stableLauncherPath = await ensureAppImageStableLauncher(cacheRootPath)
  if (
    stableLauncherPath &&
    (await isAppImageInstalledLauncherCurrent({
      appImagePath,
      cacheRootPath
    }))
  ) {
    return ensureShimForLauncher(options.userDataPath, stableLauncherPath)
  }

  const fence = await captureAppImageRuntimeFence(liveLauncherPath)
  return fence
    ? ensureShimForScript(
        options.userDataPath,
        buildAppImageLiveLauncherScript(fence.launcherPath, fence)
      )
    : null
}

type AppImageRuntimeFence = {
  runtimeRoot: string
  runtimeIdentity: string
  launcherIdentity: string
  launcherPath: string
}

async function captureAppImageRuntimeFence(
  launcherPath: string
): Promise<AppImageRuntimeFence | null> {
  if (process.platform !== 'linux') {
    return null
  }
  const resolvedLauncherPath = resolve(launcherPath)
  const runtimeRoot = dirname(dirname(dirname(resolvedLauncherPath)))
  const [runtimeIdentity, launcherIdentity] = await Promise.all([
    readFileIdentity(runtimeRoot),
    readFileIdentity(resolvedLauncherPath)
  ])
  return runtimeIdentity && launcherIdentity
    ? {
        runtimeRoot,
        runtimeIdentity,
        launcherIdentity,
        launcherPath: resolvedLauncherPath
      }
    : null
}

async function readFileIdentity(path: string): Promise<string | null> {
  try {
    const stats = await stat(path)
    return formatFileIdentity(stats)
  } catch {
    return null
  }
}

function formatFileIdentity(stats: Stats): string {
  return [
    stats.dev,
    stats.ino,
    stats.size,
    Math.floor(stats.mtimeMs / 1000),
    Math.floor(stats.ctimeMs / 1000)
  ].join(':')
}

function buildAppImageLiveLauncherScript(
  launcherPath: string,
  fence: AppImageRuntimeFence
): string {
  const runtimeRoot = quotePosixShellDoubleQuotedApostrophe(fence.runtimeRoot)
  const expectedRuntimeIdentity = quotePosixShellDoubleQuotedApostrophe(fence.runtimeIdentity)
  const expectedLauncherIdentity = quotePosixShellDoubleQuotedApostrophe(fence.launcherIdentity)
  const quotedLauncherPath = quotePosixShellDoubleQuotedApostrophe(launcherPath)
  return `#!/usr/bin/env bash
runtime_root=${runtimeRoot}
launcher=${quotedLauncherPath}
expected_runtime_identity=${expectedRuntimeIdentity}
expected_launcher_identity=${expectedLauncherIdentity}
fail() {
  printf 'Mio CLI is unavailable; reopen Mio or register the CLI again.\\n' >&2
  exit 1
}
runtime_identity="$(stat -Lc '%d:%i:%s:%Y:%Z' -- "$runtime_root" 2>/dev/null)" || fail
[[ "$runtime_identity" == "$expected_runtime_identity" ]] || fail
launcher_identity="$(stat -Lc '%d:%i:%s:%Y:%Z' -- "$launcher" 2>/dev/null)" || fail
[[ "$launcher_identity" == "$expected_launcher_identity" ]] || fail
[[ -f "$launcher" && -x "$launcher" ]] || fail
exec "$launcher" "$@"
`
}

async function ensureShimForLauncher(
  userDataPath: string,
  launcherPath: string
): Promise<string | null> {
  const script = buildBareMioCliScript(launcherPath)

  return ensureShimForScript(userDataPath, script)
}

async function ensureShimForScript(userDataPath: string, script: string): Promise<string | null> {
  const shimDir = join(userDataPath, SHIM_DIR_NAME)
  const shimPath = join(shimDir, 'mio')
  try {
    if ((await readShim(shimPath)) !== script) {
      await mkdir(shimDir, { recursive: true })
      // Bash reads scripts incrementally; an in-place rewrite can run a half-old, half-new shim.
      const tempPath = join(shimDir, `.mio-${process.pid}-${randomUUID()}.tmp`)
      try {
        await writeFile(tempPath, script, { encoding: 'utf8', mode: 0o755 })
        await chmod(tempPath, 0o755)
        await rename(tempPath, shimPath)
      } catch (error) {
        await rm(tempPath, { force: true }).catch(() => {})
        throw error
      }
    }
    await chmod(shimPath, 0o755)
  } catch {
    return null
  }
  return shimDir
}

async function readShim(shimPath: string): Promise<string | null> {
  try {
    return await readFile(shimPath, 'utf8')
  } catch {
    return null
  }
}

async function pathExists(filePath: string): Promise<boolean> {
  try {
    await access(filePath)
    return true
  } catch {
    return false
  }
}
