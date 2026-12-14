import { randomUUID } from 'node:crypto'
import { lstatSync, readFileSync, realpathSync } from 'node:fs'
import { access, mkdir, rm } from 'node:fs/promises'
import { join, resolve, sep } from 'node:path'
import { getAppEnvironment } from '../../shared/app-lifecycle/app-environment'
import type {
  ManagedDataAccountProvider,
  ManagedDataAccountsState
} from '../../shared/agent-accounts/managed-account-types'
import { captureDataAccountCredentials } from './credential-capture'
import { ManagedDataAccountProfileRemoval } from './profile-removal'
import {
  captureManagedDataAccountOriginalEnvironment,
  restoreManagedDataAccountEnvironment
} from '../../shared/agent-launch/environment/managed-data-account-environment'

import {
  isMissingManagedDataAccountPathError,
  managedDataAccountsStateSchema,
  writeManagedDataAccountsState
} from './managed-data-account-state-file'
import { ManagedDataAccountInlineAuthBaselines } from './managed-data-account-inline-auth-baselines'

export class ManagedDataAccountService {
  private pending: Promise<unknown> = Promise.resolve()
  private readonly listeners = new Set<() => void>()
  private readonly inlineAuthBaselines = new ManagedDataAccountInlineAuthBaselines()
  private readonly profileRemoval: ManagedDataAccountProfileRemoval

  constructor(
    private readonly root: string,
    removeDirectory?: (directory: string) => void | Promise<void>
  ) {
    this.profileRemoval = new ManagedDataAccountProfileRemoval(
      root,
      (path) => this.assertOwned(path),
      (contents) => managedDataAccountsStateSchema.parse(JSON.parse(contents)),
      removeDirectory
    )
    void this.mutate(async () => {
      try {
        await access(root)
      } catch {
        return
      }
      for (const provider of ['opencode', 'devin'] as const) {
        try {
          const registered = new Set(this.list(provider).accounts.map((account) => account.id))
          await this.profileRemoval.retry(provider, registered)
        } catch {
          console.warn(
            '[managed-data-accounts] Could not read accounts for private directory cleanup.'
          )
        }
      }
    })
  }

  list(provider: ManagedDataAccountProvider): ManagedDataAccountsState {
    const path = join(this.root, provider, 'accounts.json')
    try {
      return this.readState(path)
    } catch (error) {
      if (isMissingManagedDataAccountPathError(error)) {
        return { accounts: [], activeAccountId: null }
      }
      throw error
    }
  }

  add(
    provider: ManagedDataAccountProvider,
    sourceDataHome: string,
    label: string
  ): Promise<ManagedDataAccountsState> {
    return this.mutate(async () => {
      const state = this.list(provider)
      if (state.accounts.length >= 64) {
        throw new Error('Managed account limit reached.')
      }
      const id = randomUUID()
      const directory = join(this.root, provider, id)
      await mkdir(directory, { recursive: true, mode: 0o700 })
      this.assertOwned(directory)
      try {
        const integrations = await captureDataAccountCredentials(
          provider,
          sourceDataHome,
          join(directory, 'data')
        )
        return this.persist(provider, {
          accounts: [...state.accounts, { id, label, integrations, createdAt: Date.now() }],
          activeAccountId: id
        })
      } catch (error) {
        let registered = true
        try {
          registered = this.readState(join(this.root, provider, 'accounts.json')).accounts.some(
            (account) => account.id.toLowerCase() === id.toLowerCase()
          )
        } catch (metadataError) {
          if (
            metadataError instanceof Error &&
            'code' in metadataError &&
            metadataError.code === 'ENOENT'
          ) {
            registered = false
          }
          // Unreadable registry metadata cannot prove the profile is unregistered.
        }
        if (!registered) {
          await rm(directory, { recursive: true, force: true })
        }
        throw error
      }
    })
  }

  select(
    provider: ManagedDataAccountProvider,
    accountId: string | null
  ): Promise<ManagedDataAccountsState> {
    return this.mutate(async () => {
      const state = this.list(provider)
      const activeAccountId =
        accountId === null ? null : this.requireAccount(provider, accountId).id
      return this.persist(provider, { ...state, activeAccountId })
    })
  }

  remove(
    provider: ManagedDataAccountProvider,
    accountId: string
  ): Promise<ManagedDataAccountsState> {
    return this.mutate(() =>
      this.profileRemoval.remove(
        provider,
        accountId,
        this.list(provider),
        (next) => this.writeState(provider, next),
        () => this.notifyChanged()
      )
    )
  }

  launchEnvironment(provider: ManagedDataAccountProvider): Record<string, string> {
    const state = this.list(provider)
    if (!state.activeAccountId) {
      return {}
    }
    return this.environmentForAccount(provider, state.activeAccountId)
  }

  transcriptEnvironments(provider: ManagedDataAccountProvider): Record<string, string>[] {
    const state = this.list(provider)
    const selected = state.accounts.filter((account) => account.id === state.activeAccountId)
    const others = state.accounts.filter((account) => account.id !== state.activeAccountId)
    return [...selected, ...others].map((account) =>
      this.environmentForAccount(provider, account.id, state)
    )
  }

  captureOriginalEnvironment(
    environment: Record<string, string>,
    selected: Record<string, string>
  ): void {
    const value = environment.OPENCODE_AUTH_CONTENT
    let reference: string | undefined
    if (value && selected.OPENCODE_AUTH_CONTENT === '') {
      const selection = JSON.stringify([selected.XDG_DATA_HOME, selected.XDG_STATE_HOME])
      reference = this.inlineAuthBaselines.admit(value, selection)
    }
    captureManagedDataAccountOriginalEnvironment(environment, reference)
  }

  restoreOriginalEnvironment(environment: Record<string, string | undefined>): void {
    // Restoring copied references requires the original overlay captured by this service.
    const selection = JSON.stringify([
      environment.MIO_DATA_ACCOUNT_DATA_HOME,
      environment.MIO_DATA_ACCOUNT_STATE_HOME
    ])
    const ownsSelection =
      environment.MIO_DATA_ACCOUNT_PROVIDER === 'opencode' &&
      environment.OPENCODE_AUTH_CONTENT === '' &&
      environment.OPENCODE_DB === 'opencode.db' &&
      environment.XDG_DATA_HOME === environment.MIO_DATA_ACCOUNT_DATA_HOME &&
      environment.XDG_STATE_HOME === environment.MIO_DATA_ACCOUNT_STATE_HOME
    restoreManagedDataAccountEnvironment(environment, true, (reference) => {
      return ownsSelection ? this.inlineAuthBaselines.read(reference, selection) : undefined
    })
  }

  clearInlineAuthBaselines(): void {
    this.inlineAuthBaselines.clear()
  }

  environmentForAccount(
    provider: ManagedDataAccountProvider,
    accountId: string,
    state = this.list(provider)
  ): Record<string, string> {
    const { directory } = this.requireAccount(provider, accountId, state)
    return {
      XDG_DATA_HOME: join(directory, 'data'),
      XDG_STATE_HOME: join(directory, 'state'),
      ...(provider === 'opencode' ? { OPENCODE_DB: 'opencode.db', OPENCODE_AUTH_CONTENT: '' } : {})
    }
  }

  onChanged(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private requireAccount(
    provider: ManagedDataAccountProvider,
    id: string,
    state = this.list(provider)
  ): { id: string; directory: string } {
    const account = state.accounts.find((entry) => entry.id.toLowerCase() === id.toLowerCase())
    if (!account) {
      throw new Error('Managed account not found.')
    }
    const directory = join(this.root, provider, account.id.toLowerCase())
    this.assertOwned(directory)
    return { id: account.id, directory }
  }

  private persist(
    provider: ManagedDataAccountProvider,
    state: ManagedDataAccountsState
  ): ManagedDataAccountsState {
    const checked = this.writeState(provider, state)
    this.notifyChanged()
    return checked
  }

  private readState(path: string): ManagedDataAccountsState {
    this.assertOwned(path)
    return managedDataAccountsStateSchema.parse(JSON.parse(readFileSync(path, 'utf8')))
  }

  private writeState(
    provider: ManagedDataAccountProvider,
    state: ManagedDataAccountsState
  ): ManagedDataAccountsState {
    const path = join(this.root, provider, 'accounts.json')
    try {
      this.assertOwned(path)
    } catch (error) {
      if (!isMissingManagedDataAccountPathError(error)) {
        throw error
      }
    }
    return writeManagedDataAccountsState(path, state)
  }

  private notifyChanged(): void {
    for (const listener of this.listeners) {
      try {
        listener()
      } catch {
        console.warn('[managed-data-accounts] Account change listener failed.')
      }
    }
  }

  private assertOwned(path: string): void {
    if (
      lstatSync(this.root).isSymbolicLink() ||
      lstatSync(path).isSymbolicLink() ||
      !realpathSync(path).startsWith(realpathSync(this.root) + sep)
    ) {
      throw new Error('Managed account path is outside Mio account storage.')
    }
  }

  private mutate<T>(operation: () => Promise<T>): Promise<T> {
    const next = this.pending.then(operation)
    this.pending = next.catch(() => {})
    return next
  }
}

let instance: { root: string; service: ManagedDataAccountService } | undefined
let shutdownHookInstalled = false

export function getManagedDataAccountService(): ManagedDataAccountService {
  const root = resolve(getAppEnvironment().getPath('userData'), 'managed-data-accounts')
  if (instance?.root !== root) {
    instance?.service.clearInlineAuthBaselines()
    instance = { root, service: new ManagedDataAccountService(root) }
  }
  if (!shutdownHookInstalled) {
    getAppEnvironment().onWillQuit(() => {
      instance?.service.clearInlineAuthBaselines()
      instance = undefined
    })
    shutdownHookInstalled = true
  }
  return instance.service
}
