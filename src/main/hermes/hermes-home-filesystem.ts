import { lstat, mkdir, readdir, readFile, realpath, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { type ConfigParseResult, type HermesConfig, parseHermesConfig } from './hermes-config-yaml'
import { getHermesHomeAsync } from './hermes-default-home'
import { hermesActiveProfileName } from '../../shared/hermes/hermes-active-profile-home'
import { writeHooksJsonAsync } from '../agent-hooks/installation/configuration/hooks-json-write-async'
import {
  HERMES_PLUGIN_MARKER,
  HERMES_PLUGIN_NAME,
  getPluginInitSource,
  getPluginManifest
} from './hermes-managed-plugin-source'

export async function getConfigPath(home?: string): Promise<string> {
  return join(home ?? (await getHermesHomeAsync()), 'config.yaml')
}

export async function getPluginDir(home?: string): Promise<string> {
  return join(home ?? (await getHermesHomeAsync()), 'plugins', HERMES_PLUGIN_NAME)
}

/** Each root and its named profiles (`hermes -p <name>`) that carry a Mio-managed copy of the
 *  plugin, plus the existing `wanted` homes while they carry no copy of their own. */
export async function listManagedProfileHomes(
  roots: readonly string[],
  wanted: ReadonlySet<string>
): Promise<string[]> {
  const candidates = new Set<string>()
  for (const root of roots) {
    candidates.add(root)
    try {
      for (const name of await readdir(join(root, 'profiles'))) {
        candidates.add(join(root, 'profiles', name))
      }
    } catch {}
  }
  for (const home of wanted) {
    candidates.add(home)
  }
  // A HERMES_HOME pinned to a missing folder must not get a Hermes home created there.
  const states = await Promise.all(
    [...candidates].map(async (home) => ({
      home,
      files: await getPluginFilesState(await getPluginDir(home)),
      exists: (await lstat(home).catch(() => null))?.isDirectory() === true
    }))
  )
  return states
    .filter(
      ({ home, files, exists }) => files.managed || (wanted.has(home) && !files.present && exists)
    )
    .map(({ home }) => home)
}

/** The named profile Hermes runs from the root (`hermes profile use`); it may not exist. */
export async function getActiveProfileHome(root: string): Promise<string | null> {
  try {
    const name = hermesActiveProfileName(await readFile(join(root, 'active_profile'), 'utf-8'))
    return name ? join(root, 'profiles', name) : null
  } catch {
    return null
  }
}

function getManifestPath(pluginDir: string): string {
  return join(pluginDir, 'plugin.yaml')
}

function getInitPath(pluginDir: string): string {
  return join(pluginDir, '__init__.py')
}

type ConfigFileReadResult =
  | { ok: true; config: HermesConfig; content: string }
  | Extract<ConfigParseResult, { ok: false }>

async function resolveConfigReadPath(configPath: string): Promise<string> {
  try {
    const stats = await lstat(configPath)
    return stats.isSymbolicLink() ? await realpath(configPath) : configPath
  } catch (error) {
    if (isNoEntryError(error)) {
      return configPath
    }
    throw error
  }
}

export async function readConfigFile(configPath: string): Promise<ConfigFileReadResult> {
  const readPath = await resolveConfigReadPath(configPath)
  let content = ''
  try {
    content = await readFile(readPath, 'utf-8')
  } catch (error) {
    if (!isNoEntryError(error)) {
      throw error
    }
  }
  const parsed = parseHermesConfig(content)
  return parsed.ok ? { ...parsed, content } : parsed
}

export async function writeConfigFile(configPath: string, content: string): Promise<void> {
  await writeHooksJsonAsync(configPath, {}, { serialized: content })
}

export const UNMANAGED_HERMES_PLUGIN_DETAIL =
  'Hermes mio-status plugin exists but is not Mio-managed'

function isNoEntryError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT'
}

export async function getPluginFilesState(pluginDir?: string): Promise<{
  present: boolean
  managed: boolean
  unmanaged: boolean
  error: boolean
  detail: string | null
}> {
  const resolvedPluginDir = pluginDir ?? (await getPluginDir())
  let managedCount = 0
  let hasUnmanaged = false
  for (const filePath of [getManifestPath(resolvedPluginDir), getInitPath(resolvedPluginDir)]) {
    try {
      const content = await readFile(filePath, 'utf-8')
      if (content.includes(HERMES_PLUGIN_MARKER)) {
        managedCount += 1
      } else {
        hasUnmanaged = true
      }
    } catch (error) {
      if (!isNoEntryError(error)) {
        return {
          present: true,
          managed: false,
          unmanaged: false,
          error: true,
          detail: error instanceof Error ? error.message : String(error)
        }
      }
    }
  }
  if (hasUnmanaged) {
    return {
      present: true,
      managed: false,
      unmanaged: true,
      error: false,
      detail: UNMANAGED_HERMES_PLUGIN_DETAIL
    }
  }
  if (managedCount === 2) {
    return { present: true, managed: true, unmanaged: false, error: false, detail: null }
  }
  return {
    present: false,
    managed: false,
    unmanaged: false,
    error: false,
    detail: 'Managed Hermes plugin files are missing'
  }
}

export async function writePluginFiles(pluginDir?: string): Promise<void> {
  const resolvedPluginDir = pluginDir ?? (await getPluginDir())
  const state = await getPluginFilesState(resolvedPluginDir)
  if (state.unmanaged || state.error) {
    throw new Error(state.detail ?? UNMANAGED_HERMES_PLUGIN_DETAIL)
  }
  await mkdir(resolvedPluginDir, { recursive: true })
  await writeFile(getManifestPath(resolvedPluginDir), getPluginManifest(), 'utf-8')
  await writeFile(getInitPath(resolvedPluginDir), getPluginInitSource(), 'utf-8')
}
