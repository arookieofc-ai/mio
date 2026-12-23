import { randomUUID } from 'node:crypto'
import { lstat, mkdir, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { z } from 'zod'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import { writeSecureFile } from '../../shared/secure-storage/secure-file'
import type {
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
    private readonly assertOwned: (path: string) => void,
    private readonly readContents: (path: string) => string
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
      return managedDataAccountsStateSchema.parse(JSON.parse(this.readContents(path)))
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
