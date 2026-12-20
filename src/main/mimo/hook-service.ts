import { getAppEnvironment } from '../../shared/app-lifecycle/app-environment'
import { readEnvironmentVariable } from '../../shared/shell/launch/environment-overlay'
import { isAbsolute, join } from 'node:path'
import { homedir } from 'node:os'
import {
  access,
  chmod,
  constants,
  copyFile,
  lstat,
  mkdir,
  readdir,
  rename,
  stat,
  writeFile
} from 'node:fs/promises'
import { getOpenCodeFamilyPluginSource } from '../opencode/status-hooks/plugin-source/status-plugin-module-source'
import { sourceOverlayDirName } from '../opencode/status-hooks/overlay-dir-names'
import {
  clearOpenCodeOverlayManifestEntries,
  readOpenCodeOverlayManifest,
  writeOpenCodeOverlayManifest,
  type OpenCodeOverlayManifest
} from '../opencode/status-hooks/opencode-overlay-manifest'
import {
  isSafeDescendCandidate,
  mirrorEntry,
  safeRemoveOverlay
} from '../pty/scrollback/overlay-mirror'

const MIO_MIMOCODE_PLUGIN_FILE = 'mio-mimocode-status.js'
const MIMOCODE_HOOKS_DIR = 'mimocode-hooks'
const PLUGIN_ONLY_CONFIG_DIR = 'config'
const SOURCE_CONFIG_OVERLAYS_DIR = 'config-overlays'
const LEGACY_SHARED_HOME = 'shared'

async function pathExists(path: string): Promise<boolean> {
  try {
    await access(path)
    return true
  } catch {
    return false
  }
}

async function isDirectoryFollowingLinks(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isDirectory()
  } catch {
    return false
  }
}

async function mirrorInto(sourcePath: string, targetDir: string, name: string): Promise<void> {
  // MiMo may have created a same-named file in the overlay since the last launch.
  await safeRemoveOverlay(join(targetDir, name), targetDir)
  await mirrorEntry(sourcePath, join(targetDir, name))
}

// Keep MiMo-written overlay files (installed plugin deps); replace only what was mirrored last time.
async function mirrorConfigDir(sourceConfigDir: string, targetConfigDir: string): Promise<void> {
  let entries
  try {
    entries = await readdir(sourceConfigDir, { withFileTypes: true })
  } catch (error) {
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error.code === 'ENOENT' || error.code === 'ENOTDIR')
    ) {
      return
    }
    throw error
  }
  await clearOpenCodeOverlayManifestEntries(
    targetConfigDir,
    await readOpenCodeOverlayManifest(targetConfigDir),
    MIO_MIMOCODE_PLUGIN_FILE
  )
  const manifest: OpenCodeOverlayManifest = {
    topLevelEntries: [],
    pluginEntries: [],
    sourceConfigDir
  }
  for (const entry of entries) {
    const sourcePath = join(sourceConfigDir, entry.name)
    // A linked plugins dir must not be linked through, or Mio's plugin lands in the user's folder.
    if (entry.name === 'plugins' && (await isDirectoryFollowingLinks(sourcePath))) {
      const overlayPlugins = join(targetConfigDir, 'plugins')
      if (!(await ensureRealDirectory(overlayPlugins))) {
        throw new Error('MiMo overlay plugins folder is not a real directory')
      }
      for (const pluginName of await readdir(sourcePath)) {
        if (pluginName !== MIO_MIMOCODE_PLUGIN_FILE) {
          await mirrorInto(join(sourcePath, pluginName), overlayPlugins, pluginName)
          manifest.pluginEntries.push(pluginName)
        }
      }
      continue
    }
    await mirrorInto(sourcePath, targetConfigDir, entry.name)
    manifest.topLevelEntries.push(entry.name)
  }
  await writeOpenCodeOverlayManifest(targetConfigDir, manifest)
}

async function ensureRealDirectory(path: string): Promise<boolean> {
  await mkdir(path, { recursive: true })
  return isSafeDescendCandidate(await lstat(path))
}

export class MimoCodeHookService {
  clearPty(_ptyId: string): void {}

  /** MIMOCODE_CONFIG_DIR adds a config layer; MIMOCODE_HOME would also move auth and session data. */
  async buildPtyEnv(
    _ptyId: string,
    existingConfigDir?: string
  ): Promise<{ MIMOCODE_CONFIG_DIR?: string }> {
    const fallback = { MIMOCODE_CONFIG_DIR: existingConfigDir }
    const root = join(getAppEnvironment().getPath('userData'), MIMOCODE_HOOKS_DIR)
    const overlay = existingConfigDir
      ? join(root, SOURCE_CONFIG_OVERLAYS_DIR, sourceOverlayDirName(existingConfigDir))
      : join(root, PLUGIN_ONLY_CONFIG_DIR)
    try {
      if (!(await ensureRealDirectory(root)) || !(await ensureRealDirectory(overlay))) {
        return fallback
      }
      if (existingConfigDir) {
        await mirrorConfigDir(existingConfigDir, overlay)
      }
      const pluginsDir = join(overlay, 'plugins')
      if (!(await ensureRealDirectory(pluginsDir))) {
        return fallback
      }
      await writeFile(
        join(pluginsDir, MIO_MIMOCODE_PLUGIN_FILE),
        getOpenCodeFamilyPluginSource('/hook/mimo-code', { emitSessionStart: false })
      )
    } catch {
      return fallback
    }
    return { MIMOCODE_CONFIG_DIR: overlay }
  }

  /** Older builds kept MiMo data under Mio's MIMOCODE_HOME; move a login made there over once, then mark it migrated. */
  async carryOverLegacyAuth(env: Record<string, string | undefined>): Promise<void> {
    const legacyAuth = join(
      getAppEnvironment().getPath('userData'),
      MIMOCODE_HOOKS_DIR,
      LEGACY_SHARED_HOME,
      'data',
      'auth.json'
    )
    const mimoHome = readEnvironmentVariable(env, 'MIMOCODE_HOME', process.platform)
    // MiMo rejects a relative MIMOCODE_HOME; Mio would otherwise write relative to its own cwd.
    if (mimoHome && !isAbsolute(mimoHome)) {
      return
    }
    const xdgDataHome = readEnvironmentVariable(env, 'XDG_DATA_HOME', process.platform)
    // Mirrors MiMo's Global.Path.data resolution (xdg-basedir, or MIMOCODE_HOME/data).
    const dataDir = mimoHome
      ? join(mimoHome, 'data')
      : join(xdgDataHome || join(homedir(), '.local', 'share'), 'mimocode')
    const auth = join(dataDir, 'auth.json')
    try {
      if (!(await pathExists(legacyAuth))) {
        return
      }
      await mkdir(dataDir, { recursive: true })
      try {
        await copyFile(legacyAuth, auth, constants.COPYFILE_EXCL)
        await chmod(auth, 0o600)
      } catch (error) {
        if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) {
          throw error
        }
      }
      // Never restore the Mio-only login later, e.g. after the user deletes the canonical one.
      await rename(legacyAuth, `${legacyAuth}.migrated`)
    } catch {
      // A failed carry-over leaves MiMo logged out, as before; never block the launch.
    }
  }
}

export const mimoCodeHookService = new MimoCodeHookService()
