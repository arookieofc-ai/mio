import { randomUUID } from 'node:crypto'
import { constants, type Dirent } from 'node:fs'
import {
  access,
  appendFile,
  copyFile,
  lstat,
  mkdir,
  readFile,
  readdir,
  rm,
  stat,
  writeFile
} from 'node:fs/promises'
import { dirname, extname, join, parse, relative } from 'node:path'
import { isDefinitiveAbsence } from '../../../../shared/errors/definitive-filesystem-absence'
import { errnoCodeOrUnknown } from '../../../../shared/errors/errno-code'
import { renameFileWithWindowsRetryAsync } from '../../../../shared/file-write/windows-retry-file-operations'
import { migrateLegacySharedAuthToPerAccountHome } from './legacy-shared-auth-migration'
import {
  getCodexSelectionTargetForAccount,
  normalizeCodexRuntimeSelection
} from '../../account-management/runtime-selection'
import { getSystemCodexHomePath } from '../../../codex/configuration/homes/codex-home-paths'
import { CodexRuntimeHomePaths } from '../runtime-home-service-paths'
import {
  legacySessionPassDue,
  parseLegacyHistoryState,
  recordLegacySessionPassFailure,
  settleLegacyHistoryImport,
  type LegacyHistoryState
} from './legacy-history-migration'

type LegacySessionConflict = { legacyFilePath: string; runtimeFilePath: string; accountId: string }

type LegacyMigrationMarker = { completedAt: number; migratedHomeCount: number }

async function pathExists(targetPath: string): Promise<boolean> {
  try {
    await access(targetPath)
    return true
  } catch {
    return false
  }
}

export abstract class CodexRuntimeHomeLegacyMigration extends CodexRuntimeHomePaths {
  protected safeMigrateLegacySharedAuth(): void {
    const settings = this.store.getSettings()
    try {
      migrateLegacySharedAuthToPerAccountHome({
        activeHostAccountId: normalizeCodexRuntimeSelection(settings).host,
        hostAccounts: settings.codexManagedAccounts.filter(
          (account) =>
            !account.apiAccount && getCodexSelectionTargetForAccount(account).runtime === 'host'
        ),
        managedAccountsRoot: this.getManagedAccountsRoot(),
        metadataDir: this.getRuntimeMetadataDir(),
        sharedRuntimeHome: this.getRuntimeHomePath(),
        systemCodexHome: getSystemCodexHomePath()
      })
    } catch (error) {
      // Leave completion unmarked on inconclusive results so the next startup can retry.
      console.warn('[codex-runtime-home] Failed to migrate legacy shared Codex auth:', error)
    }
  }

  protected safeMigrateLegacyManagedState(): void {
    void this.migrateLegacyManagedStateIfNeeded().catch((error) => {
      console.warn('[codex-runtime-home] Failed to migrate legacy managed Codex state:', error)
    })
  }

  protected safeMigrateLegacyActiveHomePointer(): void {
    void (async () => {
      const activeHomePath = this.getLegacyHostActiveHomePath()
      if (!(await this.legacyActiveHomePathExists(activeHomePath))) {
        return
      }
      await this.repointLegacyActiveHomePointer(activeHomePath, this.getRuntimeHomePath())
    })().catch((error) => {
      console.warn('[codex-runtime-home] Failed to migrate legacy active Codex home:', error)
    })
  }

  protected async migrateLegacyManagedStateIfNeeded(): Promise<void> {
    const historyStatePath = join(this.getRuntimeMetadataDir(), 'migration-v1-history.json')
    const migrated = await pathExists(this.getMigrationMarkerPath())
    // Migrated by an older build, which merged the account histories itself.
    if (migrated && !(await pathExists(historyStatePath))) {
      return
    }
    let state: LegacyHistoryState = {}
    try {
      state = parseLegacyHistoryState(await readFile(historyStatePath, 'utf-8'))
    } catch {
      // Absent or unreadable: nothing recorded yet.
    }
    try {
      if (!migrated && legacySessionPassDue(state)) {
        await this.migrateLegacySessionsAndMarkDone(historyStatePath, state)
      }
    } finally {
      // Independent of the session copies, so one that fails can't hold the import back.
      void settleLegacyHistoryImport({
        accountsRoot: this.getManagedAccountsRoot(),
        runtimeHistoryPath: join(this.getRuntimeHomePath(), 'history.jsonl'),
        statePath: historyStatePath
      })
    }
  }

  /**
   * Copies the sessions, then keeps each one that conflicts with a runtime file beside it, then
   * marks the migration done. The conflict copies wait until every account's sessions copied: a
   * pass that fails adds none, so disk stays flat while a failure persists, and the pass that
   * succeeds keeps each conflict's latest bytes.
   */
  protected async migrateLegacySessionsAndMarkDone(
    historyStatePath: string,
    state: LegacyHistoryState
  ): Promise<void> {
    const managedHomes = await this.getLegacyManagedHomes()
    try {
      const conflicts: LegacySessionConflict[] = []
      for (const managedHomePath of managedHomes) {
        const accountId = parse(relative(this.getManagedAccountsRoot(), managedHomePath)).dir.split(
          /[\\/]/
        )[0]
        if (accountId) {
          await this.migrateLegacySessions(managedHomePath, accountId, conflicts)
        }
      }
      await this.preserveLegacySessionConflicts(conflicts)
    } catch (error) {
      await this.writeMigrationRecord(historyStatePath, recordLegacySessionPassFailure(state))
      throw error
    }
    // Present from here on: later launches owe the import until it settles.
    await this.writeMigrationRecord(historyStatePath, state)
    await this.writeMigrationRecord(this.getMigrationMarkerPath(), {
      completedAt: Date.now(),
      migratedHomeCount: managedHomes.length
    })
  }

  protected async writeMigrationRecord(
    path: string,
    record: LegacyHistoryState | LegacyMigrationMarker
  ): Promise<void> {
    const tmpPath = `${path}.${process.pid}.${randomUUID()}.tmp`
    try {
      await writeFile(tmpPath, `${JSON.stringify(record)}\n`, { encoding: 'utf-8' })
      await renameFileWithWindowsRetryAsync(tmpPath, path)
    } catch (error) {
      await rm(tmpPath, { force: true }).catch(() => undefined)
      throw error
    }
  }

  protected async getLegacyManagedHomes(): Promise<string[]> {
    const managedAccountsRoot = this.getManagedAccountsRoot()
    let accountEntries: Dirent[]
    try {
      accountEntries = await readdir(managedAccountsRoot, { withFileTypes: true })
    } catch (error) {
      if (isDefinitiveAbsence(error)) {
        return []
      }
      throw error
    }
    const managedHomes: string[] = []
    for (const entry of accountEntries) {
      if (!entry.isDirectory()) {
        continue
      }
      const managedHomePath = join(managedAccountsRoot, entry.name, 'home')
      if (await pathExists(join(managedHomePath, '.mio-managed-home'))) {
        managedHomes.push(managedHomePath)
      }
    }
    return managedHomes.sort()
  }

  // Copies each session into a free runtime name; one whose name holds other bytes is collected.
  protected async migrateLegacySessions(
    managedHomePath: string,
    accountId: string,
    conflicts: LegacySessionConflict[] = []
  ): Promise<void> {
    const legacySessionsRoot = join(managedHomePath, 'sessions')
    if (!(await pathExists(legacySessionsRoot))) {
      return
    }

    const runtimeSessionsRoot = join(this.getRuntimeHomePath(), 'sessions')
    await mkdir(runtimeSessionsRoot, { recursive: true })
    for (const legacyFilePath of await this.listFilesRecursively(legacySessionsRoot)) {
      const relativePath = relative(legacySessionsRoot, legacyFilePath)
      const runtimeFilePath = join(runtimeSessionsRoot, relativePath)
      await mkdir(dirname(runtimeFilePath), { recursive: true })
      let legacyContents: Buffer | null = null
      const readLegacy = async (): Promise<Buffer> =>
        (legacyContents ??= await readFile(legacyFilePath))
      if (
        (await this.copyLegacyFileWithoutOverwrite(legacyFilePath, runtimeFilePath, readLegacy)) ===
        'conflict'
      ) {
        conflicts.push({ legacyFilePath, runtimeFilePath, accountId })
      }
    }
  }

  // All or none: a failure removes the copies this pass made, so failing passes never pile copies
  // up. Codex never writes these names, and each was created exclusively by this pass.
  protected async preserveLegacySessionConflicts(
    conflicts: readonly LegacySessionConflict[]
  ): Promise<void> {
    const created: { conflict: LegacySessionConflict; path: string }[] = []
    try {
      for (const conflict of conflicts) {
        const preserved = await this.preserveLegacySessionConflict(conflict)
        if (preserved.copied) {
          created.push({ conflict, path: preserved.path })
        }
      }
    } catch (error) {
      for (const { path } of created) {
        await rm(path, { force: true })
      }
      throw error
    }
    for (const { conflict, path } of created) {
      await this.appendMigrationDiagnostic({
        type: 'session-conflict',
        accountId: conflict.accountId,
        runtimeFilePath: conflict.runtimeFilePath,
        preservedPath: path
      })
    }
  }

  // Copies beside the runtime file under the next free preserved name, or stops at one already
  // holding these bytes. Never replaces or writes through a name.
  protected async preserveLegacySessionConflict(conflict: LegacySessionConflict): Promise<{
    path: string
    copied: boolean
  }> {
    const { legacyFilePath, runtimeFilePath, accountId } = conflict
    let legacyContents: Buffer | null = null
    const readLegacy = async (): Promise<Buffer> =>
      (legacyContents ??= await readFile(legacyFilePath))
    for (let attempt = 0; ; attempt++) {
      const path = this.getPreservedLegacySessionPath(runtimeFilePath, accountId, attempt)
      const result = await this.copyLegacyFileWithoutOverwrite(legacyFilePath, path, readLegacy)
      if (result !== 'conflict') {
        return { path, copied: result === 'copied' }
      }
    }
  }

  /** Exclusive create never replaces or writes through a name, even one that appears after a check. */
  protected async copyLegacyFileWithoutOverwrite(
    legacyFilePath: string,
    targetPath: string,
    readLegacy: () => Promise<Buffer>
  ): Promise<'copied' | 'identical' | 'conflict'> {
    try {
      await copyFile(
        legacyFilePath,
        targetPath,
        constants.COPYFILE_EXCL | constants.COPYFILE_FICLONE
      )
      return 'copied'
    } catch (error) {
      if (errnoCodeOrUnknown(error) !== 'EEXIST') {
        throw error
      }
    }
    const legacyContents = await readLegacy()
    try {
      // A link there is not a copy of its own, whatever it reaches.
      return (await lstat(targetPath)).isFile() &&
        (await readFile(targetPath)).equals(legacyContents)
        ? 'identical'
        : 'conflict'
    } catch {
      // A dangling link or directory at this name still occupies it.
      return 'conflict'
    }
  }

  protected async listFilesRecursively(rootPath: string): Promise<string[]> {
    const targetStat = await stat(rootPath)
    if (!targetStat.isDirectory()) {
      return [rootPath]
    }

    const files: string[] = []
    for (const entry of await readdir(rootPath, { withFileTypes: true })) {
      const childPath = join(rootPath, entry.name)
      if (entry.isDirectory()) {
        this.appendListedFiles(files, await this.listFilesRecursively(childPath))
        continue
      }
      if (entry.isFile()) {
        files.push(childPath)
      }
    }
    return files.sort()
  }

  protected appendListedFiles(target: string[], source: readonly string[]): void {
    // Avoid V8's argument limit for directories too large to append with spread.
    for (const filePath of source) {
      target.push(filePath)
    }
  }

  protected getPreservedLegacySessionPath(
    runtimeFilePath: string,
    accountId: string,
    attempt: number
  ): string {
    const extension = extname(runtimeFilePath)
    const basename = runtimeFilePath.slice(0, runtimeFilePath.length - extension.length)
    const suffix = attempt === 0 ? '' : `-${attempt}`
    return `${basename}.mio-legacy-${accountId}${suffix}${extension}`
  }

  protected async appendMigrationDiagnostic(record: Record<string, string>): Promise<void> {
    const diagnosticsPath = this.getMigrationDiagnosticsPath()
    try {
      await appendFile(diagnosticsPath, `${JSON.stringify(record)}\n`, { encoding: 'utf-8' })
    } catch (error) {
      // Diagnostic failures must not abort migration after the session has been preserved.
      console.warn('[codex-runtime-home] Failed to append migration diagnostic:', error)
    }
  }
}
