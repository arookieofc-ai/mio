import type { AntigravityAccountState } from '../../shared/agent-accounts/antigravity/antigravity-account-types'
import {
  parseAntigravityNativeCredential,
  type AntigravityNativeCredential
} from './native-credential-codec'
import { fetchGoogleIdentity } from './google-userinfo-identity'
import * as saved from './native-account-rewritten-login'
import type {
  AntigravityAccountStore,
  AntigravityAccountVault,
  StoredAntigravityAccount
} from './native-account-store'
import {
  AntigravityLoginReader,
  antigravityAccountState,
  antigravityLoginMatches,
  refreshSavedAntigravityLogin,
  type AntigravityQuietRead
} from './native-account-login-view'
import * as launch from './native-account-launch-restore'

export type { AntigravityLaunchRestore } from './native-account-launch-restore'

/** Per-service mutex for vault read-modify-writes (never held across keychain prompts). */
function createVaultMutationLock(): <T>(operation: () => Promise<T>) => Promise<T> {
  let queue: Promise<unknown> = Promise.resolve()
  return <T>(operation: () => Promise<T>): Promise<T> => {
    const next = queue.then(operation, operation)
    queue = next.catch(() => undefined)
    return next
  }
}

export type AntigravityCredentialBackend = {
  parse?(contents: string): AntigravityNativeCredential
  read(): Promise<AntigravityNativeCredential | null>
  write(contents: string, expected: string | null): Promise<void>
  /** Only where `read` can raise a keychain dialog (macOS): what Mio can learn without one. */
  readWithoutPrompt?(): Promise<AntigravityQuietRead>
}

export type AntigravityAccountSwitchDetails = {
  /** Native saved account displaced by the write, or null when unsigned/unsaved. */
  displacedNativeAccountId: string | null
  /** Saved selection before this operation. */
  previousSelectedAccountId: string | null
  /** True when agy's native login was written (or publication started). */
  wroteNative: boolean
}
export type AntigravityAccountSwitchedCallback = (
  previous: string | null,
  details?: AntigravityAccountSwitchDetails
) => void

export class AntigravityAccountService {
  private mutation: Promise<unknown> = Promise.resolve()
  // Queued or running operations that may wait on a keychain dialog.
  private prompting = 0
  private readonly logins: AntigravityLoginReader
  private readonly withVaultWrite = createVaultMutationLock()
  private readonly rewrittenLogins = new saved.AntigravityRewrittenLoginIdentity(
    () => this.lookupIdentity,
    () => this.now()
  )

  constructor(
    private readonly store: AntigravityAccountStore,
    private readonly backend: AntigravityCredentialBackend,
    private readonly now: () => number = Date.now,
    private readonly lookupIdentity = fetchGoogleIdentity,
    // Only the host's service restores at launch; absent, launches still refuse a moved login.
    private readonly launchRestore?: launch.AntigravityLaunchRestore
  ) {
    this.logins = new AntigravityLoginReader(
      backend,
      store,
      (account, login) => this.matches(account, login),
      this.withVaultWrite
    )
  }

  /** Resolves once every account operation queued before it has finished. */
  settled(): Promise<void> {
    return this.serialize(async () => {}, false)
  }

  /** Never reads a login whose read could raise a keychain dialog: such a login is named from
   *  the last read while its keychain item is unchanged, else listed as signed in but unread. */
  async listAccounts(): Promise<AntigravityAccountState> {
    // Queued work may be waiting on a keychain dialog, which a keychain login lists without.
    const early = this.prompting > 0 ? await this.backend.readWithoutPrompt?.() : undefined
    return early && 'fingerprint' in early
      ? this.listKeychainLogin(early.fingerprint, false)
      : this.serialize(async () => {
          const quiet = await this.backend.readWithoutPrompt?.()
          return quiet && 'fingerprint' in quiet
            ? this.listKeychainLogin(quiet.fingerprint, true)
            : this.state(await this.reconcile(undefined, quiet))
        }, false)
  }

  private async listKeychainLogin(fingerprint: string, persist: boolean) {
    const vault = await this.store.read()
    const login = await this.logins.listed(vault, fingerprint, persist)
    return antigravityAccountState(
      vault,
      login,
      launch.restoresAtLaunch(this.launchRestore, vault, login),
      this.now()
    )
  }

  /** Reads only Mio's saved accounts, never agy's login, and waits on no other account work. */
  async readSelection(): Promise<{ selectedAccountId: string | null; accountIds: string[] }> {
    const vault = await this.store.read()
    return {
      selectedAccountId: vault.selectedAccountId,
      accountIds: vault.accounts.map((account) => account.id)
    }
  }

  /** Reads agy's login even where that may raise a keychain dialog; only for an explicit request. */
  readCurrentAccount(): Promise<AntigravityAccountState> {
    return this.serialize(async () => this.state(await this.reconcile()))
  }

  addCurrentAccount(options?: saved.AntigravityLoginSaveOptions): Promise<AntigravityAccountState> {
    return this.serialize(() => {
      const add = async () => {
        const { vault, current } = await this.reconcile()
        if (!current) {
          throw new Error('Sign in with agy on this execution host, then save the current account.')
        }
        return this.state(await this.saveCurrentLogin(vault, current, options))
      }
      return launch.withSwitchWindow(this.launchRestore, null, add)
    })
  }

  private saveCurrentLogin(
    vault: AntigravityAccountVault,
    current: AntigravityNativeCredential,
    options?: saved.AntigravityLoginSaveOptions
  ) {
    return saved.saveAntigravityLogin(vault, current, options, {
      store: this.store,
      withVaultWrite: this.withVaultWrite,
      readNative: () => this.backend.read(),
      now: this.now,
      matches: (account, login) => this.matches(account, login),
      identifyToSave: (login, saveOptions) =>
        this.rewrittenLogins.identifyToSave(login, saveOptions),
      updateSnapshot: (target, login) => this.updateSnapshot(target, login),
      savedAs: (target, accountId, replacing) => this.logins.savedAs(target, accountId, replacing)
    })
  }

  /** `switched` hears a write of agy's login as soon as it lands, even if a check after it fails,
   *  with the selection it replaced (read in this serialized step, so each sees its own). */
  selectAccount(
    id: string,
    switched?: AntigravityAccountSwitchedCallback
  ): Promise<AntigravityAccountState> {
    return this.serialize(async () => {
      const { vault, current } = await this.reconcile(id)
      const selected = vault.accounts.find((account) => account.id === id)
      if (!selected) {
        throw new Error('Antigravity account was not found.')
      }
      const previousSelected = vault.selectedAccountId ?? null
      const previousNative = current
        ? (vault.accounts.find((account) => this.matches(account, current))?.id ?? null)
        : null
      let reported = false
      const wrote = () => {
        reported = true
        switched?.(previousSelected === id ? previousNative : previousSelected, {
          displacedNativeAccountId: previousNative,
          previousSelectedAccountId: previousSelected,
          wroteNative: true
        })
      }
      const sw = launch.openSwitchTracker(this.launchRestore, id)
      const readback = await this.switchNative(selected, current, wrote, undefined, sw.onReadback)
        .then((result) => result.readback)
        .catch((error: unknown) => {
          try {
            sw.rethrow(reported && previousSelected === id, error)
          } finally {
            sw.end()
          }
        })
      let latestPrevious: string | null = null
      const latest = await this.withVaultWrite(async () => {
        const next = await this.store.read()
        if (
          !next.accounts.some((account) => account.id === id && this.matches(account, readback))
        ) {
          throw new Error('Antigravity snapshots changed during selection; refresh before retrying.')
        }
        latestPrevious = next.selectedAccountId ?? null
        next.selectedAccountId = id
        this.updateSnapshot(next, readback)
        if (latestPrevious === id) {
          this.launchRestore?.onLoginObserved?.(id, sw.observedAt(), { sync: false })
        }
        await this.store.write(next)
        return next
      })
        .catch((error: unknown) => sw.rethrow(previousSelected === id, error))
        .finally(sw.end)
      if (!reported && latestPrevious !== id) {
        switched?.(latestPrevious)
      }
      return this.state({ vault: latest, current: readback })
    })
  }

  removeAccount(id: string): Promise<AntigravityAccountState> {
    return this.serialize(async () => {
      const { vault, current } = await this.reconcile()
      const account = vault.accounts.find((entry) => entry.id === id)
      if (!account) {
        throw new Error('Antigravity account was not found.')
      }
      if (current && this.matches(account, current)) {
        throw new Error('Switch agy to another account before removing the one it is signed in to.')
      }
      const vault = await this.withVaultWrite(async () => {
        const latest = await this.store.read()
        latest.accounts = latest.accounts.filter((entry) => entry.id !== id)
        // Only Mio's snapshot goes; agy keeps its own login, so a removed selection must stop gating launches.
        if (latest.selectedAccountId === id) {
          latest.selectedAccountId = null
        }
        await this.store.write(latest)
        return latest
      })
      return this.state({ vault, current })
    })
  }

  /** Persists the host's drifting-account set without prompting or blocking account operations. */
  readonly syncDriftingAccounts = () =>
    launch.syncAntigravityDriftingAccounts(this.store, this.withVaultWrite, this.launchRestore)

  /** The selected account ('' when none) agy's login was found or put on; null when `quiet` left
   *  it unread or skipped an external saved account. */
  async prepareForLaunch(
    options: { mayPrompt?: boolean; quiet?: boolean } = {}
  ): Promise<string | null> {
    return launch.prepareAntigravityLoginForLaunch(
      {
        store: this.store,
        readWithoutPrompt: this.backend.readWithoutPrompt?.bind(this.backend),
        logins: this.logins,
        launchRestore: this.launchRestore,
        isPrompting: () => this.prompting > 0,
        matches: (account, current) => this.matches(account, current),
        reconcile: (id, quiet) => this.reconcile(id, quiet),
        identifyForLaunch: (current) => this.rewrittenLogins.identifyForLaunch(current),
        readNative: () => this.backend.read(),
        persistVerifiedLogin: () => this.logins.persistLastRead(),
        saveCurrentLogin: (vault, current, replacing) =>
          this.saveCurrentLogin(vault, current, { replacing }),
        switchNative: (selected, current, wrote, beforeWrite, onReadback) =>
          this.switchNative(selected, current, wrote, beforeWrite, onReadback),
        serialize: (operation, mayPrompt) => this.serialize(operation, mayPrompt)
      },
      options
    )
  }

  private async switchNative(
    selected: StoredAntigravityAccount,
    current: AntigravityNativeCredential | null,
    wrote?: () => void,
    beforeWrite?: () => void,
    onReadback?: () => () => void
  ) {
    const switching = !current || !this.matches(selected, current)
    if (switching) {
      try {
        beforeWrite?.()
        await this.backend.write(selected.credentials, current?.contents ?? null)
      } catch (error) {
        if (error instanceof Error && 'published' in error && error.published === true) {
          wrote?.()
        }
        throw error
      }
      wrote?.()
    }
    const confirm = onReadback?.()
    const { current: readback, fingerprint } = await this.logins.read()
    this.logins.note(fingerprint, readback)
    if (!readback || !this.matches(selected, readback)) {
      throw new Error(
        'Antigravity account switching could not be verified; refresh before retrying.'
      )
    }
    confirm?.()
    return { readback, switching }
  }

  private matches(
    account: StoredAntigravityAccount,
    current: AntigravityNativeCredential
  ): boolean {
    return antigravityLoginMatches(account, current, this.backend.parse)
  }

  /** `quiet`: what the caller already read without a prompt, so it isn't read twice. */
  private async reconcile(selectedId?: string, quiet?: AntigravityQuietRead) {
    const native = await this.logins.read(quiet)
    let vault = await this.store.read()
    let current = native.current
    let identifiedByLookup = false
    if (
      current &&
      !current.identity &&
      vault.accounts.some((account) => account.subject) &&
      !vault.accounts.some((account) => this.matches(account, current!))
    ) {
      identifiedByLookup = true
      current = await this.rewrittenLogins.identify(current, vault.accounts, (account, login) =>
        this.matches(account, login)
      )
      // Re-read after network identity lookup so a delayed read never restores an older vault.
      vault = await this.store.read()
    }
    this.logins.note(native.fingerprint, current)
    if (selectedId !== undefined) {
      const selected = vault.accounts.find((account) => account.id === selectedId)
      if (!selected) {
        throw new Error('Antigravity account was not found.')
      }
      const parseCredential = this.backend.parse ?? parseAntigravityNativeCredential
      parseCredential(selected.credentials)
    }
    if (current && this.updateSnapshot(vault, current)) {
      await this.withVaultWrite(() => this.store.write(vault))
    }
    return { vault, current, fingerprint: native.fingerprint, identifiedByLookup }
  }

  private updateSnapshot(vault: AntigravityAccountVault, current: AntigravityNativeCredential) {
    return refreshSavedAntigravityLogin(vault, current, (a) => this.matches(a, current), this.now())
  }

  private state({
    vault,
    current
  }: {
    vault: AntigravityAccountVault
    current: AntigravityNativeCredential | null
  }): AntigravityAccountState {
    const login = current ? this.logins.view(vault, current) : null
    return antigravityAccountState(
      vault,
      login,
      launch.restoresAtLaunch(this.launchRestore, vault, login),
      this.now()
    )
  }

  private serialize<T>(operation: () => Promise<T>, mayPrompt = true): Promise<T> {
    const prompts = Number(mayPrompt)
    this.prompting += prompts
    const next = this.mutation.then(operation, operation).finally(() => (this.prompting -= prompts))
    this.mutation = next.catch(() => undefined)
    return next
  }
}
