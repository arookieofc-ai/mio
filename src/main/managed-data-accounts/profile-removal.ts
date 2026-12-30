import { access, lstat, mkdir, readdir, readFile, rename, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { z } from 'zod'
import { removeHostTree } from '../filesystem/host-tree-removal'
import { managedDataAccountProviders } from '../../shared/agent-accounts/managed-account-types'
import type {
  ManagedDataAccountProvider,
  ManagedDataAccountsState
} from '../../shared/agent-accounts/managed-account-types'
import { writeSecureFile } from '../../shared/secure-storage/secure-file'

async function pathExists(path: string): Promise<boolean> {
  try {
    await access(path)
    return true
  } catch {
    return false
  }
}

export class ManagedDataAccountProfileRemoval {
  constructor(
    private readonly root: string,
    private readonly assertOwned: (path: string) => void,
    private readonly parseState: (contents: string) => ManagedDataAccountsState,
    private readonly removeDirectory: (directory: string) => void | Promise<void> = removeHostTree
  ) {}

  async remove(
    provider: ManagedDataAccountProvider,
    accountId: string,
    state: ManagedDataAccountsState,
    publish: (state: ManagedDataAccountsState) => ManagedDataAccountsState,
    changed: () => void
  ): Promise<ManagedDataAccountsState> {
    if (!z.uuid().safeParse(accountId).success) {
      throw new Error('Managed account not found.')
    }
    const pathId = accountId.toLowerCase()
    const directory = join(this.root, provider, pathId)
    const pendingDirectory = join(this.root, provider, '.pending-delete', pathId)
    const metadataPath = join(this.root, provider, 'accounts.json')
    const rollbackPath = `${metadataPath}.${pathId}.rollback`
    if (!state.accounts.some((account) => account.id === accountId)) {
      if (state.accounts.some((account) => account.id.toLowerCase() === accountId.toLowerCase())) {
        throw new Error('Managed account not found.')
      }
      if (await pathExists(directory)) {
        if (!(await this.hasRemovalBackup(rollbackPath, accountId))) {
          throw new Error('Managed account not found.')
        }
        await this.quarantine(directory, pendingDirectory)
        changed()
      } else if (
        !(await pathExists(pendingDirectory)) &&
        !(await this.hasRemovalBackup(rollbackPath, accountId))
      ) {
        throw new Error('Managed account not found.')
      }
      await this.discardBackup(rollbackPath)
      await this.cleanup(pendingDirectory)
      return state
    }
    if (await pathExists(rollbackPath)) {
      this.assertOwned(rollbackPath)
    }
    if (!writeSecureFile(rollbackPath, await readFile(metadataPath, 'utf8'), { durable: true })) {
      await rm(rollbackPath, { force: true })
      throw new Error('Could not restrict account metadata backup permissions.')
    }
    let next: ManagedDataAccountsState
    try {
      next = publish({
        accounts: state.accounts.filter((account) => account.id !== accountId),
        activeAccountId: state.activeAccountId === accountId ? null : state.activeAccountId
      })
      await this.quarantine(directory, pendingDirectory)
    } catch (error) {
      try {
        await rename(rollbackPath, metadataPath)
      } catch (rollbackError) {
        throw new AggregateError(
          [error, rollbackError],
          'Account removal failed and its private metadata backup could not be restored; retry removal to recover.',
          { cause: error }
        )
      }
      throw error
    }
    await this.discardBackup(rollbackPath)
    changed()
    // Partial filesystem cleanup cannot safely roll back a committed registry removal.
    await this.cleanup(pendingDirectory)
    return next
  }

  private async quarantine(directory: string, pendingDirectory: string): Promise<void> {
    if (!(await pathExists(directory))) {
      return
    }
    this.assertOwned(dirname(directory))
    this.assertOwned(directory)
    if (await pathExists(pendingDirectory)) {
      throw new Error('Account already has a pending removal directory.')
    }
    const pendingRoot = dirname(pendingDirectory)
    await mkdir(pendingRoot, { recursive: true, mode: 0o700 })
    this.assertOwned(pendingRoot)
    await rename(directory, pendingDirectory)
  }

  private async hasRemovalBackup(rollbackPath: string, accountId: string): Promise<boolean> {
    if (!(await pathExists(rollbackPath))) {
      return false
    }
    this.assertOwned(dirname(rollbackPath))
    this.assertOwned(rollbackPath)
    if (!(await lstat(rollbackPath)).isFile()) {
      return false
    }
    try {
      const backup = this.parseState(await readFile(rollbackPath, 'utf8'))
      return backup.accounts.some((account) => account.id.toLowerCase() === accountId.toLowerCase())
    } catch {
      return false
    }
  }

  private async retryBackups(providerRoot: string, registered: Set<string>): Promise<void> {
    const entries = await readdir(providerRoot, { withFileTypes: true })
    for (const entry of entries) {
      const accountId = /^accounts\.json\.(.+)\.rollback$/.exec(entry.name)?.[1]
      if (
        !entry.isFile() ||
        !accountId ||
        !z.uuid().safeParse(accountId).success ||
        registered.has(accountId.toLowerCase())
      ) {
        continue
      }
      const rollbackPath = join(providerRoot, entry.name)
      try {
        if (!(await this.hasRemovalBackup(rollbackPath, accountId))) {
          continue
        }
        const pendingDirectory = join(providerRoot, '.pending-delete', accountId)
        await this.quarantine(join(providerRoot, accountId), pendingDirectory)
        await this.discardBackup(rollbackPath)
      } catch {
        console.warn('[managed-data-accounts] Could not recover interrupted account removal.')
      }
    }
  }

  private async discardBackup(rollbackPath: string): Promise<void> {
    try {
      await rm(rollbackPath, { force: true })
    } catch {
      console.warn('[managed-data-accounts] Could not remove account metadata backup.')
    }
  }

  private async cleanup(directory: string): Promise<void> {
    if (!(await pathExists(directory))) {
      return
    }
    try {
      this.assertOwned(dirname(directory))
      this.assertOwned(directory)
      await this.removeDirectory(directory)
    } catch {
      console.warn(
        '[managed-data-accounts] Account removed; private directory cleanup is deferred.'
      )
    }
  }

  async recover(
    list: (provider: ManagedDataAccountProvider) => ManagedDataAccountsState
  ): Promise<void> {
    if (!(await pathExists(this.root))) {
      return
    }
    for (const provider of managedDataAccountProviders) {
      try {
        const registered = new Set(list(provider).accounts.map((account) => account.id))
        await this.retry(provider, registered)
      } catch {
        console.warn(
          '[managed-data-accounts] Could not read accounts for private directory cleanup.'
        )
      }
    }
  }

  private async retry(
    provider: ManagedDataAccountProvider,
    registered: Set<string>
  ): Promise<void> {
    const providerRoot = join(this.root, provider)
    if (!(await pathExists(providerRoot))) {
      return
    }
    try {
      this.assertOwned(providerRoot)
      // UUID case variants can identify the same directory.
      const registeredIds = new Set([...registered].map((id) => id.toLowerCase()))
      await this.retryBackups(providerRoot, registeredIds)
      const pendingRoot = join(providerRoot, '.pending-delete')
      if (!(await pathExists(pendingRoot))) {
        return
      }
      this.assertOwned(pendingRoot)
      const entries = await readdir(pendingRoot, { withFileTypes: true })
      for (const entry of entries) {
        if (
          !entry.isDirectory() ||
          !z.uuid().safeParse(entry.name).success ||
          registeredIds.has(entry.name.toLowerCase())
        ) {
          continue
        }
        await this.cleanup(join(pendingRoot, entry.name))
        if (!(await pathExists(join(providerRoot, entry.name)))) {
          await this.discardBackup(join(providerRoot, `accounts.json.${entry.name}.rollback`))
        }
      }
    } catch {
      console.warn('[managed-data-accounts] Could not retry private account directory cleanup.')
    }
  }
}
