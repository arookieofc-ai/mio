import { lstatSync, readFileSync, realpathSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'
import { getAppEnvironment, hasAppEnvironment } from '../../shared/app-lifecycle/app-environment'
import {
  isNativeCliAccountProvider,
  nativeCliHome,
  type NativeCliAccountProvider,
  type ManagedDataAccountProvider,
  type ManagedDataAccountsState
} from '../../shared/agent-accounts/managed-account-types'
import {
  OpenCodeProviderSaveParams,
  type OpenCodeProviderSave,
  type OpenCodeProviderSettings
} from '../../shared/rpc-contract/accounts/opencode-provider-params'
import {
  openCodeProviderPath,
  readOpenCodeProvider,
  saveOpenCodeProvider
} from './opencode-provider-config'
import { nativeApiFiles } from './native-cli-credentials'
import {
  applyServiceProfile,
  assertServiceProfile,
  type ServiceProfile
} from './api-service-profile'
import { registerDataLogin } from './credential-capture'
import {
  importMagpieAccount,
  LegacyMagpieSessions,
  type MagpieDataAccount
} from './magpie-data-account'
import { withFileTransactionLock } from '../filesystem/file-transaction-lock'
import { ManagedDataAccountProfileRemoval } from './profile-removal'
import {
  ManagedDataAccountStateFile,
  managedDataAccountsStateSchema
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
      (path) => readFileSync(path, 'utf8'),
      () => this.notifyChanged(),
      this.legacySessions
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
    return this.stateFile.read(provider)
  }

  add(
    provider: ManagedDataAccountProvider,
    sourceDataHome: string,
    label: string,
    accountId?: string
  ): Promise<ManagedDataAccountsState> {
    if (isNativeCliAccountProvider(provider)) {
      throw new Error('Use the native CLI to sign in to this account.')
    }
    return this.mutate(() =>
      registerDataLogin(this.stateFile, provider, sourceDataHome, label, accountId)
    )
  }

  saveNativeLogin(
    provider: NativeCliAccountProvider,
    home: string,
    signal: AbortSignal,
    accountId?: string
  ) {
    return this.mutate(() => this.stateFile.saveNativeLogin(provider, home, signal, accountId))
  }

  importMagpieAccount(input: MagpieDataAccount, renew = false): Promise<'imported' | 'skipped'> {
    return this.mutate(() => importMagpieAccount(this.stateFile, input, renew))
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

  applyServiceProfile(profile: ServiceProfile): Promise<boolean> {
    return this.mutate(() => applyServiceProfile(this.stateFile, profile))
  }

  saveOpenCodeProvider(input: OpenCodeProviderSave): Promise<ManagedDataAccountsState> {
    const settings = OpenCodeProviderSaveParams.parse(input)
    return this.mutate(() =>
      saveOpenCodeProvider(this.stateFile, settings, () => this.notifyChanged())
    )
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
      if (selected) {
        await this.environmentForAccount(provider, selected.account.id, state)
      }
      return this.stateFile.persist(provider, {
        ...state,
        activeAccountId: selected?.account.id ?? null
      })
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

  activeCliHome(provider: NativeCliAccountProvider): string | undefined {
    return this.stateFile.activeCliHome(provider)
  }

  async verifyCliProfile(provider: NativeCliAccountProvider, home: string): Promise<void> {
    const account = this.stateFile.managedCliAccount(provider, home)
    if (account) {
      await assertServiceProfile(join(home, nativeApiFiles[provider]), account)
    }
  }

  isManagedCliHome(provider: NativeCliAccountProvider | 'devin', home: string): boolean {
    return !!this.stateFile.managedCliAccount(provider, home)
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
    if (account.needsSignIn) {
      throw new Error('Sign in again before launching this account.')
    }
    const environment = accountDataEnvironment(provider, directory)
    if (provider === 'gemini' || (provider === 'devin' && account.integrations.includes('devin'))) {
      this.stateFile.assertCliHome(provider, join(directory, 'data'), account)
    }
    if (isNativeCliAccountProvider(provider)) {
      const home = environment[nativeCliHome[provider]]
      this.stateFile.assertCliHome(provider, home, account)
      await assertServiceProfile(join(home, nativeApiFiles[provider]), account)
    }
    if (provider === 'opencode' && account.openCodeProvider) {
      await (account.apiServiceId
        ? assertServiceProfile(openCodeProviderPath(directory), account)
        : readOpenCodeProvider(directory, account.id))
      environment.OPENCODE_CONFIG = openCodeProviderPath(directory)
    }
    return environment
  }

  onChanged(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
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

  private assertOwned(path: string) {
    const stats = lstatSync(path)
    if (
      lstatSync(this.root).isSymbolicLink() ||
      stats.isSymbolicLink() ||
      !realpathSync(path).startsWith(realpathSync(this.root) + sep)
    ) {
      throw new Error('Managed account path is outside Mio account storage.')
    }
    return stats
  }

  private mutate<T>(operation: () => Promise<T>): Promise<T> {
    const next = this.pending.then(() =>
      withFileTransactionLock(this.root, operation, { existingDirectory: true })
    )
    this.pending = next.catch(() => {})
    return next
  }
}

export function activeNativeCliHome(provider: NativeCliAccountProvider): string | undefined {
  return hasAppEnvironment() ? getManagedDataAccountService().activeCliHome(provider) : undefined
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
