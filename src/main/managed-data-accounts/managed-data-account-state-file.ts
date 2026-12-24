import { randomUUID } from 'node:crypto'
import { lstat, mkdir, rm } from 'node:fs/promises'
import type { Stats } from 'node:fs'
import { basename, dirname, join, relative } from 'node:path'
import { z } from 'zod'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import { writeSecureFile } from '../../shared/secure-storage/secure-file'
import {
  nativeCredentialFiles,
  readNativeLogin,
  saveNativeCredentials
} from './native-cli-credentials'
import type { LegacyMagpieSessions } from './magpie-data-account'
import type {
  NativeCliAccountProvider,
  ManagedDataAccountProvider,
  ManagedDataAccountsState,
  ManagedDataAccountSummary
} from '../../shared/agent-accounts/managed-account-types'

export const managedDataAccountsStateSchema = lazyZodSchema(() =>
  z.object({
    accounts: z
      .array(
        z.object({
          id: z.uuid(),
          label: z.string().min(1).max(120),
          integrations: z.array(z.string()).max(64),
          nativeIdentity: z
            .string()
            .regex(/^[0-9a-f]{64}$/)
            .optional(),
          openCodeProvider: z.literal(true).optional(),
          magpieSourceId: z
            .string()
            .regex(/^[0-9a-f]{64}$/)
            .optional(),
          credentialKind: z.enum(['oauth', 'api', 'session']).optional(),
          needsSignIn: z.literal(true).optional(),
          createdAt: z.number()
        })
      )
      .max(64),
    activeAccountId: z.uuid().nullable()
  })
)

export function isMissingManagedDataAccountPathError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error.code === 'ENOENT' || error.code === 'ENOTDIR')
  )
}

export class ManagedAccountNotFoundError extends Error {}

export class ManagedDataAccountStateFile {
  constructor(
    private readonly root: string,
    private readonly assertOwned: (path: string) => Stats,
    private readonly readContents: (path: string) => string,
    private readonly notifyChanged: () => void,
    private readonly legacySessions: LegacyMagpieSessions
  ) {}

  requireAccount(
    provider: ManagedDataAccountProvider,
    id: string,
    state = this.read(provider)
  ): { account: ManagedDataAccountSummary; directory: string } {
    const account = state.accounts.find((entry) => entry.id.toLowerCase() === id.toLowerCase())
    if (!account) {
      throw new ManagedAccountNotFoundError('Managed account not found.')
    }
    const directory = join(this.root, provider, account.id.toLowerCase())
    this.assertOwned(directory)
    return { account, directory }
  }

  activeCliHome(provider: NativeCliAccountProvider): string | undefined {
    const state = this.read(provider)
    if (!state.activeAccountId) {
      return undefined
    }
    const { directory } = this.requireAccount(provider, state.activeAccountId, state)
    const home = join(directory, 'home')
    this.assertCliHome(provider, home)
    return home
  }

  isManagedCliHome(provider: NativeCliAccountProvider, home: string): boolean {
    const root = join(this.root, provider)
    const id = basename(dirname(home))
    if (relative(join(root, id, 'home'), home) !== '') {
      return false
    }
    this.requireAccount(provider, id)
    this.assertCliHome(provider, home)
    return true
  }

  assertCliHome(provider: NativeCliAccountProvider, home: string): void {
    if (!this.assertOwned(home).isDirectory()) {
      throw new Error('Invalid CLI account directory.')
    }
    const file = join(home, nativeCredentialFiles[provider])
    if (!this.assertOwned(file).isFile()) {
      throw new Error('Invalid CLI account credentials.')
    }
  }

  async saveNativeLogin(
    provider: NativeCliAccountProvider,
    home: string,
    signal: AbortSignal
  ): Promise<ManagedDataAccountsState> {
    const { data, label, nativeIdentity } = await readNativeLogin(provider, home)
    signal.throwIfAborted()
    const state = this.read(provider)
    const existing = state.accounts.find((account) => account.nativeIdentity === nativeIdentity)
    if (existing) {
      const { directory } = this.requireAccount(provider, existing.id, state)
      await saveNativeCredentials(provider, directory, data, signal)
      existing.label = label
      delete existing.needsSignIn
      return this.persist(provider, { ...state, activeAccountId: existing.id })
    }
    return this.register(provider, label, async (directory) => {
      await saveNativeCredentials(provider, directory, data, signal)
      return { nativeIdentity, integrations: [provider], credentialKind: 'oauth' }
    })
  }

  register(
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
      read: () => this.read(provider),
      publish: (state) => this.persist(provider, state)
    })
  }

  persist(
    provider: ManagedDataAccountProvider,
    state: ManagedDataAccountsState
  ): ManagedDataAccountsState {
    const checked = this.write(provider, state)
    this.notifyChanged()
    return checked
  }

  requireOpenCodeProvider(accountId: string, state = this.read('opencode')) {
    const entry = this.requireAccount('opencode', accountId, state)
    if (!entry.account.openCodeProvider) {
      throw new Error('This OpenCode account uses its original login.')
    }
    return entry
  }

  read(provider: ManagedDataAccountProvider): ManagedDataAccountsState {
    const path = join(this.root, provider, 'accounts.json')
    try {
      this.assertOwned(path)
      const state = managedDataAccountsStateSchema.parse(JSON.parse(this.readContents(path)))
      if (provider === 'opencode') {
        this.legacySessions.apply(state.accounts)
      }
      return state
    } catch (error) {
      if (isMissingManagedDataAccountPathError(error)) {
        return { accounts: [], activeAccountId: null }
      }
      throw error
    }
  }

  write(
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
    const checked = managedDataAccountsStateSchema.parse(state)
    if (!writeSecureFile(path, JSON.stringify(checked), { durable: true })) {
      throw new Error('Could not restrict account metadata permissions.')
    }
    return checked
  }
}

type AccountCredentials = Omit<ManagedDataAccountSummary, 'id' | 'label' | 'createdAt'>

export type PrepareAccount = (directory: string, id: string) => Promise<AccountCredentials>

export async function registerManagedDataAccount(options: {
  providerRoot: string
  label: string
  preserveSelection?: boolean
  prepare: PrepareAccount
  assertOwned: (path: string) => void
  read: () => ManagedDataAccountsState
  publish: (state: ManagedDataAccountsState) => ManagedDataAccountsState
}): Promise<ManagedDataAccountsState> {
  const state = options.read()
  if (state.accounts.length >= 64) {
    throw new Error('Managed account limit reached.')
  }
  const id = randomUUID()
  const directory = join(options.providerRoot, id)
  for (const parent of [dirname(options.providerRoot), options.providerRoot]) {
    await mkdir(parent, { recursive: true, mode: 0o700 })
    if (!(await lstat(parent)).isDirectory()) {
      throw new Error('Expected a private account directory.')
    }
  }
  await mkdir(directory, { mode: 0o700 })
  options.assertOwned(directory)
  try {
    const credentials = await options.prepare(directory, id)
    return options.publish({
      accounts: [
        ...state.accounts,
        { id, label: options.label, ...credentials, createdAt: Date.now() }
      ],
      activeAccountId: options.preserveSelection ? state.activeAccountId : id
    })
  } catch (error) {
    // A durable write can fail after publishing. Keep the directory if ownership is uncertain.
    let registered = true
    try {
      registered = options.read().accounts.some((account) => account.id.toLowerCase() === id)
    } catch {
      console.warn('[managed-data-accounts] Could not verify account registration after failure.')
    }
    if (!registered) {
      await rm(directory, { recursive: true, force: true })
    }
    throw error
  }
}
