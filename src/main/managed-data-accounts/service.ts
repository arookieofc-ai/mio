import { lstatSync, readFileSync, realpathSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'
import { getAppEnvironment } from '../../shared/app-lifecycle/app-environment'
import type {
  ManagedDataAccountProvider,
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
import {
  canRenewMagpieAccount,
  LegacyMagpieSessions,
  prepareMagpieAccount,
  renewMagpieAccount,
  type MagpieDataAccount
} from './magpie-data-account'
import { withFileTransactionLock } from '../filesystem/file-transaction-lock'
import { ManagedDataAccountProfileRemoval } from './profile-removal'
import {
  ManagedDataAccountStateFile,
  registerManagedDataAccount,
  managedDataAccountsStateSchema,
  type PrepareAccount
} from './managed-data-account-state-file'
import {
  ManagedDataAccountInlineAuthBaselines,
  accountDataEnvironment
} from './managed-data-account-inline-auth-baselines'

export { ManagedAccountNotFoundError } from './managed-data-account-state-file'

export class ManagedDataAccountService {
  private pending: Promise<unknown> = Promise.resolve()
  private readonly listeners = new Set<() => void>()
  private readonly legacySessions = new LegacyMagpieSessions()
  private readonly inlineAuthBaselines: ManagedDataAccountInlineAuthBaselines
  private readonly stateFile: ManagedDataAccountStateFile
  private readonly profileRemoval: ManagedDataAccountProfileRemoval

  constructor(
    private readonly root: string,
    removeDirectory?: (directory: string) => void | Promise<void>
  ) {
    this.inlineAuthBaselines = new ManagedDataAccountInlineAuthBaselines(root)
    this.stateFile = new ManagedDataAccountStateFile(
      root,
      (path) => this.assertOwned(path),
      (path) => readFileSync(path, 'utf8')
    )
    this.profileRemoval = new ManagedDataAccountProfileRemoval(
      root,
      (path) => this.assertOwned(path),
      (contents) => managedDataAccountsStateSchema.parse(JSON.parse(contents)),
      removeDirectory
    )
    void this.mutate(async () => {
      await this.profileRemoval.recover((provider) => this.list(provider))
      const state = this.list('opencode')
      const changed = await this.legacySessions.detect(
        state.accounts,
        (id) => this.stateFile.requireAccount('opencode', id, state).directory
      )
      if (changed) {
        this.notifyChanged()
      }
    })
  }

  list(provider: ManagedDataAccountProvider): ManagedDataAccountsState {
    const state = this.stateFile.read(provider)
    if (provider === 'opencode') {
      this.legacySessions.apply(state.accounts)
    }
    return state
  }

  add(
    provider: ManagedDataAccountProvider,
    sourceDataHome: string,
    label: string
  ): Promise<ManagedDataAccountsState> {
    return this.mutate(() =>
      this.register(provider, label, (directory) =>
        captureDataAccountCredentials(provider, sourceDataHome, join(directory, 'data'))
      )
    )
  }

  importMagpieAccount(input: MagpieDataAccount, renew = false): Promise<'imported' | 'skipped'> {
    return this.mutate(async () => {
      const state = this.list(input.provider)
      const existing = state.accounts.find((account) => account.magpieSourceId === input.sourceId)
      if (existing) {
        if (!renew || !canRenewMagpieAccount(existing, input)) {
          return 'skipped'
        }
        const { directory } = this.stateFile.requireAccount(input.provider, existing.id, state)
        await renewMagpieAccount(directory, input)
        delete existing.needsSignIn
        this.persist(input.provider, state)
        return 'imported'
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
    const { account, directory } = this.stateFile.requireOpenCodeProvider(accountId)
    const { baseUrl, models } = await readOpenCodeProvider(directory, account.id)
    return { baseUrl, models }
  }

  saveOpenCodeProvider(input: OpenCodeProviderSave): Promise<ManagedDataAccountsState> {
    const settings = OpenCodeProviderSaveParams.parse(input)
    if ('label' in settings) {
      return this.mutate(() =>
        this.register(
          'opencode',
          settings.label,
          async (directory, id) => {
            await writeOpenCodeProvider(directory, id, settings)
            return { integrations: [openCodeProviderId(id)], openCodeProvider: true }
          },
          settings.preserveSelection
        )
      )
    }
    return this.mutate(async () => {
      const state = this.list('opencode')
      const { account, directory } = this.stateFile.requireOpenCodeProvider(
        settings.accountId,
        state
      )
      const saved = await readOpenCodeProvider(directory, account.id)
      await writeOpenCodeProvider(directory, account.id, saved, settings)
      this.notifyChanged()
      return state
    })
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
      const selected =
        accountId === null ? null : this.stateFile.requireAccount(provider, accountId, state)
      if (selected?.account.needsSignIn) {
        throw new Error('Sign in again before selecting this account.')
      }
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
        (next) => this.stateFile.write(provider, next),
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
    return accountDataEnvironment(
      provider,
      this.stateFile.requireAccount(provider, id, state).directory
    )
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
    const { directory, account } = this.stateFile.requireAccount(provider, accountId, state)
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

  private persist(
    provider: ManagedDataAccountProvider,
    state: ManagedDataAccountsState
  ): ManagedDataAccountsState {
    const checked = this.stateFile.write(provider, state)
    this.notifyChanged()
    return checked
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
