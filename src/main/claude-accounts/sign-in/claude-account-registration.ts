import type { OpenCodeProviderSave } from '../../../shared/rpc-contract/accounts/opencode-provider-params'
import { managedApiProvider } from '../../providers/accounts/managed-api-provider'
import { randomUUID } from 'node:crypto'
import type {
  ClaudeAccountSignIn,
  ClaudeRateLimitAccountsState,
  ClaudeSignInRequest
} from '../../../shared/agent-accounts/managed-account-types'
import { claudeStateFileAsync, readClaudeFolderLoginAsync } from './claude-account-folder'
import { parseWslUncPath } from '../../../shared/file-access/wsl-paths'
import { isClaudeFolderLoginForAccount } from '../selection/claude-folder-login-identity'
import type {
  ClaudeAccountRuntime,
  ClaudeAccountSelection,
  ClaudeAccountStore,
  ClaudeAccountUsage
} from '../selection/claude-account-selection'
import type { ClaudeAccountFolder } from '../runtime-auth-service'
import type { ClaudeCommandConfig } from './claude-command-process'
import { findDuplicateClaudeAccount } from './claude-duplicate-account'
import {
  commitClaudeReauthStagingFolder,
  createClaudeReauthStagingFolder,
  removeClaudeReauthStagingFolder
} from './claude-reauth-staging'
import {
  getClaudeSignInTarget,
  type ClaudeAccountSelectionTarget
} from '../selection/runtime-selection'

export const CLAUDE_SIGN_IN_NOT_FINISHED_MESSAGE =
  'Claude has not finished signing in to this account yet. Finish the sign-in in the terminal, then try again.'
const CLAUDE_LOGIN_WITHOUT_ACCOUNT_MESSAGE =
  'Claude login completed, but Mio could not resolve the account email.'

type StagedClaudeReauth = {
  staging: ClaudeAccountFolder
  real: ClaudeAccountFolder
  target: ClaudeAccountSelectionTarget
}

/** Publish accounts only after login, so abandoned sign-ins never appear in the list. */
export class ClaudeAccountRegistration {
  private readonly stagedReauths = new Map<string, StagedClaudeReauth>()

  constructor(
    private readonly deps: {
      store: ClaudeAccountStore
      rateLimits: ClaudeAccountUsage
      runtimeAuth: ClaudeAccountRuntime
      selection: ClaudeAccountSelection
    }
  ) {}

  async saveApiProvider(
    input: OpenCodeProviderSave,
    requested: ClaudeAccountSelectionTarget = { runtime: 'host' },
    importSource?: { magpieSourceId: string }
  ): Promise<ClaudeRateLimitAccountsState> {
    const { store, selection, runtimeAuth } = this.deps
    if ('accountId' in input) {
      const home = selection.apiHome(input.accountId)
      if (selection.requireAccount(input.accountId).managedAuthRuntime === 'host') {
        await runtimeAuth.prepareAccountFolder(input.accountId, { runtime: 'host' })
      }
      await managedApiProvider('claude', home, input.accountId).save(input)
      selection.saveSettings({
        claudeManagedAccounts: store
          .getSettings()
          .claudeManagedAccounts.map((account) =>
            account.id === input.accountId ? { ...account, updatedAt: Date.now() } : account
          )
      })
      return selection.list()
    }

    const target = getClaudeSignInTarget(requested)
    const id = randomUUID()
    const previous = store.getSettings().claudeManagedAccounts
    try {
      const folder = await runtimeAuth.prepareAccountFolder(id, target, 'api-key')
      await managedApiProvider('claude', folder.readPath, id).save(input)
      const now = Date.now()
      selection.saveSettings({
        claudeManagedAccounts: [
          ...previous,
          {
            id,
            email: input.label,
            ...importSource,
            apiAccount: true,
            authMethod: 'api-key',
            managedAuthPath: folder.readPath,
            managedAuthRuntime: target.runtime,
            wslDistro: target.wslDistro ?? null,
            wslLinuxAuthPath: target.runtime === 'wsl' ? folder.configDir : null,
            createdAt: now,
            updatedAt: now,
            lastAuthenticatedAt: now
          }
        ]
      })
      return importSource || input.preserveSelection
        ? selection.list()
        : await selection.select(id, target)
    } catch (error) {
      if (selection.findAccount(id)) {
        selection.saveSettings({ claudeManagedAccounts: previous })
      }
      await runtimeAuth.removeAccountFolder(id, target)
      throw error
    }
  }

  async begin(request: ClaudeSignInRequest): Promise<ClaudeAccountSignIn> {
    const { accountId, target, folder } = await this.prepare(request)
    return { accountId, configDir: folder.configDir, ...target }
  }

  async signIn(
    request: ClaudeSignInRequest,
    login: (folder: ClaudeCommandConfig) => Promise<void>
  ): Promise<ClaudeRateLimitAccountsState> {
    const { accountId, target, folder } = await this.prepare(request)
    const signIn = { accountId, ...target }
    try {
      const resolvedWslDistro =
        target.runtime === 'wsl'
          ? (target.wslDistro ?? parseWslUncPath(folder.readPath)?.distro ?? null)
          : null
      await login({
        windowsPath: folder.readPath,
        linuxPath: target.runtime === 'wsl' ? folder.configDir : null,
        wslDistro: resolvedWslDistro
      })
      return await this.finish(signIn, CLAUDE_LOGIN_WITHOUT_ACCOUNT_MESSAGE)
    } catch (error) {
      // Preserve the sign-in error if cleanup also fails.
      await this.cancel(signIn).catch((cleanupError: unknown) =>
        console.warn(
          '[claude-accounts] Could not delete an unfinished sign-in folder:',
          cleanupError
        )
      )
      throw error
    }
  }

  private async prepare(request: ClaudeSignInRequest) {
    const saved = request.accountId ? this.deps.selection.requireAccount(request.accountId) : null
    const target = getClaudeSignInTarget(request, saved)
    const accountId = saved?.id ?? randomUUID()
    const real = await this.deps.runtimeAuth.prepareAccountFolder(accountId, target)
    if (!saved) {
      return { accountId, target, folder: real }
    }
    await this.cleanupStagedReauth(accountId).catch((error: unknown) => {
      console.warn('[claude-accounts] Could not delete previous re-auth staging folder:', error)
    })
    const staging = await createClaudeReauthStagingFolder(real, target)
    this.stagedReauths.set(accountId, { staging, real, target })
    return { accountId, target, folder: staging }
  }

  async cancel(signIn: Omit<ClaudeAccountSignIn, 'configDir'>): Promise<void> {
    if (await this.cleanupStagedReauth(signIn.accountId)) {
      return
    }
    if (!this.deps.selection.findAccount(signIn.accountId)) {
      await this.deps.runtimeAuth.removeAccountFolder(
        signIn.accountId,
        getClaudeSignInTarget(signIn)
      )
    }
  }

  async finish(
    signIn: Omit<ClaudeAccountSignIn, 'configDir'>,
    notSignedInMessage = CLAUDE_SIGN_IN_NOT_FINISHED_MESSAGE
  ): Promise<ClaudeRateLimitAccountsState> {
    const { store, rateLimits, runtimeAuth, selection } = this.deps
    const saved = selection.findAccount(signIn.accountId)
    const target = getClaudeSignInTarget(signIn, saved)
    const staged = this.stagedReauths.get(signIn.accountId)
    // A saved account never signs in directly to its real folder; missing staging means no active login.
    if (saved && !staged) {
      throw new Error(notSignedInMessage)
    }
    // Merge onboarding into the state file created by a new-account login.
    const realFolder = staged
      ? staged.real
      : await runtimeAuth.prepareAccountFolder(signIn.accountId, target)
    const loginReadPath = staged ? staged.staging.readPath : realFolder.readPath
    const stateFile = await claudeStateFileAsync(loginReadPath)
    const login = await readClaudeFolderLoginAsync(stateFile)
    if (!login) {
      throw new Error(notSignedInMessage)
    }
    const accounts = store.getSettings().claudeManagedAccounts
    const scope = {
      managedAuthRuntime: target.runtime ?? 'host',
      wslDistro: target.runtime === 'wsl' ? (target.wslDistro ?? null) : null
    } as const
    const findDuplicate = () =>
      findDuplicateClaudeAccount(
        selection
          .list()
          .accounts.filter((entry) => !entry.apiAccount && entry.id !== signIn.accountId),
        { email: login.email, organizationUuid: login.organizationUuid, ...scope }
      )
    if (saved) {
      if (!isClaudeFolderLoginForAccount(accounts, saved, login)) {
        const duplicate = findDuplicate()
        await this.cleanupStagedReauth(signIn.accountId).catch((cleanupError: unknown) => {
          console.warn(
            '[claude-accounts] Could not delete a refused re-auth staging folder:',
            cleanupError
          )
        })
        if (duplicate) {
          throw new Error(
            `You signed in as ${describeLogin(login)}, which another Claude account already uses. Sign in again as ${describeLogin(saved)}.`
          )
        }
        throw new Error(
          `You signed in as ${describeLogin(login)}, not ${describeLogin(saved)}. Sign in again as ${describeLogin(saved)}, or add it as a new account.`
        )
      }
    } else if (findDuplicate()) {
      await runtimeAuth.removeAccountFolder(signIn.accountId, target)
      throw new Error('This Claude account is already added.')
    }
    if (staged) {
      const realStateFile = await claudeStateFileAsync(staged.real.readPath)
      const previousLogin = await readClaudeFolderLoginAsync(realStateFile)
      const preserveExistingCredentials =
        !previousLogin ||
        (saved !== undefined && isClaudeFolderLoginForAccount(accounts, saved, previousLogin))
      try {
        await commitClaudeReauthStagingFolder(
          staged.staging,
          staged.real,
          staged.target,
          preserveExistingCredentials
        )
      } finally {
        await this.cleanupStagedReauth(signIn.accountId).catch((cleanupError: unknown) => {
          console.warn(
            '[claude-accounts] Could not delete a finished re-auth staging folder:',
            cleanupError
          )
        })
      }
      this.forgetStagedReauth(signIn.accountId)
    }
    const latestAccounts = store.getSettings().claudeManagedAccounts
    const now = Date.now()
    selection.saveSettings({
      claudeManagedAccounts: [
        ...latestAccounts.filter((entry) => entry.id !== signIn.accountId),
        {
          id: signIn.accountId,
          email: login.email,
          organizationUuid: login.organizationUuid,
          organizationName: login.organizationName,
          managedAuthPath: realFolder.readPath,
          ...scope,
          wslLinuxAuthPath: target.runtime === 'wsl' ? realFolder.configDir : null,
          authMethod: 'subscription-oauth',
          createdAt: saved?.createdAt ?? now,
          updatedAt: now,
          lastAuthenticatedAt: now
        }
      ]
    })
    rateLimits.evictInactiveClaudeCache(signIn.accountId)
    // Publish the new folder for terminals using the selected account.
    await runtimeAuth.syncForCurrentSelection(target)
    selection.refreshUsage(undefined, target)
    return selection.list()
  }

  async removeWithStagedCleanup<T>(accountId: string, remove: () => Promise<T>): Promise<T> {
    await this.cleanupStagedReauth(accountId).catch((error: unknown) => {
      console.warn('[claude-accounts] Could not delete staged re-auth folder:', error)
    })
    try {
      return await remove()
    } finally {
      if (!this.deps.selection.findAccount(accountId)) {
        this.forgetStagedReauth(accountId)
      }
    }
  }

  forgetStagedReauth(accountId: string): void {
    this.stagedReauths.delete(accountId)
  }

  private async cleanupStagedReauth(accountId: string): Promise<boolean> {
    const staged = this.stagedReauths.get(accountId)
    if (!staged) {
      return false
    }
    await removeClaudeReauthStagingFolder(staged.staging, staged.target)
    if (this.stagedReauths.get(accountId) === staged) {
      this.stagedReauths.delete(accountId)
    }
    return true
  }
}

// Same-email rows differ only by organization, so name it when known.
function describeLogin(login: { email: string; organizationName?: string | null }): string {
  return login.organizationName ? `${login.email} (${login.organizationName})` : login.email
}
