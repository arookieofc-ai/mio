import { mkdirSync } from 'node:fs'
import { lstat, mkdir, readlink, rename, rmdir, symlink, unlink } from 'node:fs/promises'
import { getAppEnvironment } from '../../../shared/app-lifecycle/app-environment'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import {
  getMioManagedCodexHomePath,
  getMioUserDataPath
} from '../../codex/configuration/homes/codex-home-paths'
import type { CodexMirroredHomeStatus } from './runtime-home-service-types'
import { CodexRuntimeHomeState } from './runtime-home-service-state'

export abstract class CodexRuntimeHomePaths extends CodexRuntimeHomeState {
  protected getRuntimeHomePath(): string {
    return getMioManagedCodexHomePath()
  }

  /** Resolve config-mirror status without side effects; a ready null path means no mirror runs. */
  getMirroredHostHomePathForStatus(): CodexMirroredHomeStatus {
    const selfContainedAccount = this.getSelfContainedManagedHostAccount()
    if (selfContainedAccount) {
      const resolved = this.resolveSelfContainedManagedHome(selfContainedAccount)
      if (resolved.kind === 'indeterminate') {
        // An unreadable home cannot claim the healthy no-mirror status.
        return { kind: 'unavailable' }
      }
      return { kind: 'ready', homePath: resolved.kind === 'owned' ? resolved.homePath : null }
    }
    if (this.isHostSystemDefaultRealHomeSelected()) {
      return { kind: 'ready', homePath: null }
    }
    return {
      kind: 'ready',
      homePath: join(getMioUserDataPath(), 'codex-runtime-home', 'home')
    }
  }

  protected getRuntimeAuthPath(): string {
    return join(this.getRuntimeHomePath(), 'auth.json')
  }

  protected getSystemDefaultSnapshotPath(): string {
    return join(this.getRuntimeMetadataDir(), 'system-default-auth.json')
  }

  protected getRuntimeLogoutMarkerPath(): string {
    return join(this.getRuntimeMetadataDir(), 'system-default-runtime-logout.json')
  }

  protected getSharedRuntimeAuthProvenancePath(): string {
    return join(this.getRuntimeMetadataDir(), 'shared-runtime-auth-provenance.json')
  }

  protected getRuntimeMetadataDir(): string {
    const metadataDir = join(getAppEnvironment().getPath('userData'), 'codex-runtime-home')
    mkdirSync(metadataDir, { recursive: true })
    return metadataDir
  }

  protected getLegacyHostActiveHomePath(): string {
    return join(this.getRuntimeMetadataDir(), 'active', 'host', 'home')
  }

  protected getMigrationMarkerPath(): string {
    return join(this.getRuntimeMetadataDir(), 'migration-v1.json')
  }

  protected getMigrationDiagnosticsPath(): string {
    return join(this.getRuntimeMetadataDir(), 'migration-diagnostics.jsonl')
  }

  protected getManagedAccountsRoot(): string {
    return join(getAppEnvironment().getPath('userData'), 'codex-accounts')
  }

  protected async repointLegacyActiveHomePointer(
    activeHomePath: string,
    runtimeHomePath: string
  ): Promise<void> {
    if (await this.activeHomeAlreadyPointsToRuntimeHome(activeHomePath, runtimeHomePath)) {
      return
    }
    if (!(await this.legacyActiveHomeLinkIsReplaceable(activeHomePath))) {
      return
    }

    await mkdir(runtimeHomePath, { recursive: true })
    await mkdir(dirname(activeHomePath), { recursive: true })
    const nextLinkPath = `${activeHomePath}.next-${process.pid}-${Date.now()}`
    await this.removeLegacyActiveHomeLinkIfOwned(nextLinkPath)
    try {
      await symlink(
        runtimeHomePath,
        nextLinkPath,
        process.platform === 'win32' && (await lstat(runtimeHomePath)).isDirectory()
          ? 'junction'
          : undefined
      )
      try {
        await rename(nextLinkPath, activeHomePath)
      } catch (error) {
        if (!(await this.legacyActiveHomeLinkIsReplaceable(activeHomePath))) {
          throw error
        }
        await this.removeLegacyActiveHomeLinkIfOwned(activeHomePath)
        await rename(nextLinkPath, activeHomePath)
      }
    } finally {
      await this.removeLegacyActiveHomeLinkIfOwned(nextLinkPath)
    }
  }

  protected async activeHomeAlreadyPointsToRuntimeHome(
    activeHomePath: string,
    runtimeHomePath: string
  ): Promise<boolean> {
    try {
      return this.linkTargetsMatch(await readlink(activeHomePath), activeHomePath, runtimeHomePath)
    } catch {
      return false
    }
  }

  protected linkTargetsMatch(
    linkTarget: string,
    linkPath: string,
    expectedTargetPath: string
  ): boolean {
    const resolvedLinkTarget = isAbsolute(linkTarget)
      ? resolve(linkTarget)
      : resolve(dirname(linkPath), linkTarget)
    return resolvedLinkTarget === resolve(expectedTargetPath)
  }

  protected async legacyActiveHomeLinkIsReplaceable(activeHomePath: string): Promise<boolean> {
    try {
      const stat = await lstat(activeHomePath)
      return stat.isSymbolicLink() || (await this.isWindowsReadableLink(activeHomePath))
    } catch {
      return true
    }
  }

  protected async legacyActiveHomePathExists(activeHomePath: string): Promise<boolean> {
    try {
      await lstat(activeHomePath)
      return true
    } catch {
      return false
    }
  }

  protected async removeLegacyActiveHomeLinkIfOwned(activeHomePath: string): Promise<void> {
    try {
      const stat = await lstat(activeHomePath)
      if (stat.isSymbolicLink()) {
        await unlink(activeHomePath)
      } else if (await this.isWindowsReadableLink(activeHomePath)) {
        await rmdir(activeHomePath)
      }
    } catch {
      // Missing or inaccessible temporary links are handled by the caller.
    }
  }

  protected async isWindowsReadableLink(targetPath: string): Promise<boolean> {
    if (process.platform !== 'win32') {
      return false
    }
    try {
      await readlink(targetPath)
      return true
    } catch {
      return false
    }
  }
}
