import { lstatSync, readFileSync, realpathSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'
import { getAppEnvironment } from '../../shared/app-lifecycle/app-environment'
import type {
  ManagedDataAccountProvider,
  ManagedDataAccountSummary,
  ManagedDataAccountsState
} from '../../shared/agent-accounts/managed-account-types'
import {
  OpenCodeProviderSaveParams,
  type OpenCodeProviderSave,
  type OpenCodeProviderSettings
} from '../../shared/rpc-contract/accounts/opencode-provider-params'
import {
  openCodeProviderId,
  openCodeProviderPath,
  readOpenCodeProvider,
  writeOpenCodeProvider
} from './opencode-provider-config'
import { captureDataAccountCredentials } from './credential-capture'
import { prepareMagpieAccount, type MagpieDataAccount } from './magpie-data-account'
import { withFileTransactionLock } from '../filesystem/file-transaction-lock'
import { ManagedDataAccountProfileRemoval } from './profile-removal'
import {
  isMissingManagedDataAccountPathError,
  registerManagedDataAccount,
  writeManagedDataAccountsState,
  managedDataAccountsStateSchema,
  type PrepareAccount
} from './managed-data-account-state-file'
import {
  ManagedDataAccountInlineAuthBaselines,
  accountDataEnvironment
} from './managed-data-account-inline-auth-baselines'

export class ManagedAccountNotFoundError extends Error {}

export class ManagedDataAccountService {
  private pending: Promise<unknown> = Promise.resolve()
  private readonly listeners = new Set<() => void>()
  private readonly inlineAuthBaselines: ManagedDataAccountInlineAuthBaselines
  private readonly profileRemoval: ManagedDataAccountProfileRemoval

  constructor(
    private readonly root: string,
    removeDirectory?: (directory: string) => void | Promise<void>
  ) {
    this.inlineAuthBaselines = new ManagedDataAccountInlineAuthBaselines(root)
    this.profileRemoval = new ManagedDataAccountProfileRemoval(
      root,
      (path) => this.assertOwned(path),
      (contents) => managedDataAccountsStateSchema.parse(JSON.parse(contents)),
      removeDirectory
    )
    void this.mutate(() => this.profileRemoval.recover((provider) => this.list(provider)))
  }

  list(provider: ManagedDataAccountProvider): ManagedDataAccountsState {
    const path = join(this.root, provider, 'accounts.json')
    try {
      this.assertOwned(path)
      return managedDataAccountsStateSchema.parse(JSON.parse(readFileSync(path, 'utf8')))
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
    return this.mutate(() =>
      this.register(provider, label, async (directory) => ({
        integrations: await captureDataAccountCredentials(
          provider,
          sourceDataHome,
          join(directory, 'data')
        )
      }))
    )
  }

  importMagpieAccount(input: MagpieDataAccount): Promise<'imported' | 'skipped'> {
    return this.mutate(async () => {
      const state = this.list(input.provider)
      if (state.accounts.some((account) => account.magpieSourceId === input.sourceId)) {
        return 'skipped'
      }
      await this.register(input.provider, input.label, prepareMagpieAccount(input), true)
      return 'imported'
    })
  }

  async listAfterMutations(
    provider: ManagedDataAccountProvider
  ): Promise<ManagedDataAccountsState> {
    await this.pending
    return this.list(provider)
  }

  async getOpenCodeProvider(accountId: string): Promise<OpenCodeProviderSettings> {
    const { account, directory } = this.requireOpenCodeProvider(accountId)
    const { baseUrl, models } = await readOpenCodeProvider(directory, account.id)
    return { baseUrl, models }
  }

  saveOpenCodeProvider(input: OpenCodeProviderSave): Promise<ManagedDataAccountsState> {
    const settings = OpenCodeProviderSaveParams.parse(input)
    if ('label' in settings) {
      return this.mutate(() =>
        this.register('opencode', settings.label, async (directory, id) => {
          await writeOpenCodeProvider(directory, id, settings)
          return { integrations: [openCodeProviderId(id)], openCodeProvider: true }
        })
      )
    }
    return this.mutate(async () => {
      const state = this.list('opencode')
      const { account, directory } = this.requireOpenCodeProvider(settings.accountId, state)
      const saved = await readOpenCodeProvider(directory, account.id)
      await writeOpenCodeProvider(directory, account.id, saved, settings)
      this.notifyChanged()
      return state
    })
  }

  private requireOpenCodeProvider(accountId: string, state = this.list('opencode')) {
    const entry = this.requireAccount('opencode', accountId, state)
    if (!entry.account.openCodeProvider) {
      throw new Error('This OpenCode account uses its original login.')
    }
    return entry
  }

  private register(
    provider: ManagedDataAccountProvider,
    label: string,
    prepare: PrepareAccount,
    preserveSelection = false
  ): Promise<ManagedDataAccountsState> {
    return registerManagedDataAccount({
      providerRoot: join(this.root, provider),
      label,
      preserveSelection,
      prepare,
      assertOwned: (path) => this.assertOwned(path),
      read: () => this.list(provider),
      publish: (state) => this.persist(provider, state)
    })
  }

  select(
    provider: ManagedDataAccountProvider,
    accountId: string | null
  ): Promise<ManagedDataAccountsState> {
    return this.mutate(async () => {
      const state = this.list(provider)
      const selected = accountId === null ? null : this.requireAccount(provider, accountId, state)
      if (provider === 'opencode' && selected?.account.openCodeProvider) {
        await readOpenCodeProvider(selected.directory, selected.account.id)
      }
      return this.persist(provider, { ...state, activeAccountId: selected?.account.id ?? null })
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

  async launchEnvironment(provider: ManagedDataAccountProvider): Promise<Record<string, string>> {
    const state = this.list(provider)
    if (!state.activeAccountId) {
      return {}
    }
    return this.environmentForAccount(provider, state.activeAccountId, state)
  }

  transcriptEnvironments(provider: ManagedDataAccountProvider): Record<string, string>[] {
    const state = this.list(provider)
    const selected = state.accounts.filter((account) => account.id === state.activeAccountId)
    const others = state.accounts.filter((account) => account.id !== state.activeAccountId)
    return [...selected, ...others].map(({ id }) => this.transcriptEnvironment(provider, id, state))
  }

  transcriptEnvironment(
    provider: ManagedDataAccountProvider,
    id: string,
    state = this.list(provider)
  ): Record<string, string> {
    return accountDataEnvironment(provider, this.requireAccount(provider, id, state).directory)
  }

  captureOriginalEnvironment(
    environment: Record<string, string>,
    selected: Record<string, string>
  ): void {
    this.inlineAuthBaselines.captureOriginalEnvironment(environment, selected)
  }

  restoreOriginalEnvironment(environment: Record<string, string | undefined>): void {
    this.inlineAuthBaselines.restoreOriginalEnvironment(environment)
  }

  clearInlineAuthBaselines(): void {
    this.inlineAuthBaselines.clear()
  }

  async environmentForAccount(
    provider: ManagedDataAccountProvider,
    accountId: string,
    state = this.list(provider)
  ): Promise<Record<string, string>> {
    const { directory, account } = this.requireAccount(provider, accountId, state)
    const environment = accountDataEnvironment(provider, directory)
    if (provider === 'opencode' && account.openCodeProvider) {
      await readOpenCodeProvider(directory, account.id)
      environment.OPENCODE_CONFIG = openCodeProviderPath(directory)
    }
    return environment
  }

  onChanged(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private requireAccount(
    provider: ManagedDataAccountProvider,
    id: string,
    state = this.list(provider)
  ): { account: ManagedDataAccountSummary; directory: string } {
    const account = state.accounts.find((entry) => entry.id.toLowerCase() === id.toLowerCase())
    if (!account) {
      throw new ManagedAccountNotFoundError('Managed account not found.')
    }
    const directory = join(this.root, provider, account.id.toLowerCase())
    this.assertOwned(directory)
    return { account, directory }
  }

  private persist(
    provider: ManagedDataAccountProvider,
    state: ManagedDataAccountsState
  ): ManagedDataAccountsState {
    const checked = this.writeState(provider, state)
    this.notifyChanged()
    return checked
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
    const next = this.pending.then(() =>
      withFileTransactionLock(this.root, operation, { existingDirectory: true })
    )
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
