import { lstat, readdir, readFile, realpath } from 'node:fs/promises'
import { isAbsolute, join, resolve } from 'node:path'
import { isDefinitiveAbsence } from '../../../../shared/errors/definitive-filesystem-absence'
import { normalizeRuntimePathForComparison as norm } from '../../../../shared/file-access/cross-platform-path'
import {
  hasTopLevelSqliteHome,
  readCodexConfiguredSqliteHome
} from '../../configuration/toml/config-toml-shared-sqlite-home'
import { isEmptyLegacyCopyName } from './codex-rollout-legacy-copy-names'
import type { NameState } from './codex-rollout-name-states'

const STATE_DB_PATTERN = /^state_(\d+)\.sqlite$/

export type HomeStateDbStatus =
  | { kind: 'absent' }
  | {
      kind: 'present'
      sqliteKey: string
      dbDir: string
      stateDbPath: string
      isStore: boolean
    }
  | { kind: 'unreadable'; error: string }

export type DbGroup = {
  sqliteKey: string
  dbDir: string
  stateDbPath: string
  homes: { homePath: string; isStore: boolean }[]
  entries: NameState[]
}

export const reconcileErrorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

export const reconcilePathKey = (path: string): string => norm(path)

export async function reconcileRealpathUnlessAbsent(path: string): Promise<string | null | Error> {
  try {
    return await realpath(path)
  } catch (error) {
    if (isDefinitiveAbsence(error)) {
      return null
    }
    return error instanceof Error ? error : new Error(String(error))
  }
}

async function fsIdentityKey(path: string): Promise<string | null> {
  try {
    const entry = await lstat(path, { bigint: true })
    return entry.ino === 0n ? reconcilePathKey(path) : `${entry.dev}:${entry.ino}`
  } catch {
    return null
  }
}

export async function readHomeStateDbStatus(homePath: string): Promise<HomeStateDbStatus> {
  const unreadable = (error: string): HomeStateDbStatus => ({ kind: 'unreadable', error })
  const home = await reconcileRealpathUnlessAbsent(homePath)
  if (home instanceof Error) {
    return unreadable(reconcileErrorMessage(home))
  }
  if (home === null) {
    return { kind: 'absent' }
  }
  let config = ''
  try {
    config = await readFile(join(home, 'config.toml'), 'utf8')
  } catch (error) {
    if (!isDefinitiveAbsence(error)) {
      return unreadable(reconcileErrorMessage(error))
    }
  }
  const configuredHome = readCodexConfiguredSqliteHome(config)
  if (!configuredHome && hasTopLevelSqliteHome(config)) {
    return unreadable('Unparsable sqlite_home in config.toml.')
  }
  const environmentHome = configuredHome ? undefined : process.env.CODEX_SQLITE_HOME?.trim()
  if (environmentHome && !isAbsolute(environmentHome)) {
    return unreadable('Relative CODEX_SQLITE_HOME cannot be resolved safely.')
  }
  const configuredDir = configuredHome ? resolve(home, configuredHome) : undefined
  const dbDirInput = configuredDir ?? (environmentHome ? resolve(environmentHome) : home)
  const dbDir = await reconcileRealpathUnlessAbsent(dbDirInput)
  if (dbDir instanceof Error) {
    return unreadable(reconcileErrorMessage(dbDir))
  }
  if (dbDir === null) {
    return { kind: 'absent' }
  }
  let entries: string[]
  try {
    entries = await readdir(dbDir)
  } catch (error) {
    return isDefinitiveAbsence(error)
      ? { kind: 'absent' }
      : unreadable(reconcileErrorMessage(error))
  }
  const newest = entries.reduce<{ version: number; name: string } | null>((best, name) => {
    const match = STATE_DB_PATTERN.exec(name)
    return match && (!best || Number(match[1]) > best.version)
      ? { version: Number(match[1]), name }
      : best
  }, null)
  if (!newest) {
    return { kind: 'absent' }
  }
  const dbPath = await reconcileRealpathUnlessAbsent(join(dbDir, newest.name))
  if (dbPath instanceof Error) {
    return unreadable(reconcileErrorMessage(dbPath))
  }
  if (dbPath === null) {
    return { kind: 'absent' }
  }
  const sqliteKey = await fsIdentityKey(dbPath)
  if (!sqliteKey) {
    return unreadable('Could not stat state database.')
  }
  return {
    kind: 'present',
    sqliteKey,
    dbDir,
    stateDbPath: dbPath,
    isStore: reconcilePathKey(dbDir) === reconcilePathKey(home)
  }
}

export const rolloutPathWithZstTwin = (filePath: string): [string, string] => [
  filePath,
  filePath.endsWith('.zst') ? filePath.slice(0, -4) : `${filePath}.zst`
]

export async function groupDbEntries(
  found: readonly NameState[],
  statusOf: (homePath: string) => Promise<HomeStateDbStatus>
): Promise<{ ok: true; groups: DbGroup[] } | { ok: false; error: string }> {
  const entries = found.filter(
    (state) => state.isHardLink && !isEmptyLegacyCopyName(state.path, state.size)
  )
  const byDb = new Map<string, DbGroup>()
  const homeOf = (root: string) => resolve(root, '..')
  const homes = [...new Set(entries.map((state) => homeOf(state.name.root)))]
  const statuses = await Promise.all(homes.map((homePath) => statusOf(homePath)))
  for (const [index, status] of statuses.entries()) {
    if (status.kind === 'unreadable') {
      return { ok: false, error: status.error }
    }
    if (status.kind !== 'present') {
      continue
    }
    const group = byDb.get(status.sqliteKey) ?? {
      sqliteKey: status.sqliteKey,
      dbDir: status.dbDir,
      stateDbPath: status.stateDbPath,
      homes: [],
      entries: []
    }
    group.entries.push(...entries.filter((state) => homeOf(state.name.root) === homes[index]))
    group.homes.push({ homePath: homes[index], isStore: status.isStore })
    byDb.set(status.sqliteKey, group)
  }
  const groups = [...byDb.values()]
  groups.forEach((group) =>
    group.homes.sort((left, right) => Number(right.isStore) - Number(left.isStore))
  )
  return { ok: true, groups }
}
