import type {
  AntigravityAccountStore,
  AntigravityAccountVault,
  StoredAntigravityAccount
} from './native-account-store'
import type { AntigravityNativeCredential } from './native-credential-codec'
import {
  AntigravityLaunchRestoreError,
  type AntigravityLoginEvidence,
  type AntigravityLoginReader,
  type AntigravityQuietRead
} from './native-account-login-view'
import type { AntigravityRewrittenLoginIdentity } from './native-account-rewritten-login'
import { AntigravityKeychainAccessError, withBriefKeychainAccess } from './native-macos-credentials'

const NATIVE_ACCOUNT_CHANGED =
  'The native Antigravity account changed. Select the account again in Accounts before launching agy.'

export type AntigravityLaunchRestore = {
  /** True while Mio's own agy sign-in may have put a login it hasn't saved yet in the slot. */
  signInHoldsLogin: () => boolean
}

export type AntigravityLaunchPrepareDeps = {
  store: AntigravityAccountStore
  backend: {
    read(): Promise<AntigravityNativeCredential | null>
    readWithoutPrompt?(): Promise<AntigravityQuietRead>
  }
  logins: AntigravityLoginReader
  rewrittenLogins: AntigravityRewrittenLoginIdentity
  launchRestore?: AntigravityLaunchRestore
  isPrompting: () => boolean
  withVaultWrite: <T>(operation: () => Promise<T>) => Promise<T>
  matches: (account: StoredAntigravityAccount, current: AntigravityNativeCredential) => boolean
  reconcile: (
    selectedId?: string,
    quiet?: AntigravityQuietRead
  ) => Promise<{
    vault: Awaited<ReturnType<AntigravityAccountStore['read']>>
    current: AntigravityNativeCredential | null
    fingerprint: string | null
    identifiedByLookup: boolean
  }>
  saveCurrentLogin: (
    vault: AntigravityAccountVault,
    current: AntigravityNativeCredential,
    replacing: string
  ) => Promise<{
    vault: AntigravityAccountVault
    current: AntigravityNativeCredential
    savedId: string | null
  }>
  switchNative: (
    selected: StoredAntigravityAccount,
    current: AntigravityNativeCredential | null
  ) => Promise<unknown>
  serialize: <T>(operation: () => Promise<T>, mayPrompt?: boolean) => Promise<T>
}

function logNativeAccountMismatch(
  selectedId: string | null,
  selected: StoredAntigravityAccount | undefined,
  current: AntigravityNativeCredential | null,
  savedMatches: number,
  outcome: string
): void {
  console.warn('[antigravity] launch native account mismatch:', {
    selected: selected ? (selected.email ?? 'unnamed') : 'missing',
    selectedId: selectedId?.slice(0, 8) ?? 'none',
    native: !current
      ? 'signed-out'
      : (current.identity?.email ?? (current.identity ? 'identified' : 'unidentified')),
    nativeSubject: current?.identity?.subject?.slice(0, 8) ?? 'none',
    savedMatches,
    outcome
  })
}

/** agy's login didn't move while Google named it: the same contents, or, where only a keychain
 *  fingerprint can tell without a dialog, the same keychain item revision. */
async function nativeLoginStillMatches(
  deps: AntigravityLaunchPrepareDeps,
  contents: string,
  fingerprint: string | null
): Promise<boolean> {
  if (deps.backend.readWithoutPrompt) {
    const after = await deps.backend.readWithoutPrompt()
    if ('credential' in after) {
      return after.credential?.contents === contents
    }
    return fingerprint !== null && after.fingerprint === fingerprint
  }
  return (await deps.backend.read())?.contents === contents
}

/** Saves the login agy signed in over the selected account so the launch can stay on it;
 *  refuses when Google can't name it, when its name is ambiguous, or when agy moved on while
 *  the lookup ran. */
async function saveUnsavedNativeLogin(
  deps: AntigravityLaunchPrepareDeps,
  current: AntigravityNativeCredential,
  fingerprint: string | null,
  identifiedByLookup: boolean,
  replacing: string
): Promise<
  | {
      status: 'saved'
      vault: AntigravityAccountVault
      current: AntigravityNativeCredential
      savedId: string
    }
  | { status: 'unidentified' | 'ambiguous' | 'changed' }
> {
  const neededLookup = identifiedByLookup || !current.identity
  const identity = current.identity ?? (await deps.rewrittenLogins.identifyForLaunch(current))
  if (!identity?.subject) {
    return { status: 'unidentified' }
  }
  const identified = current.identity ? current : { ...current, identity }
  // The identity lookup crosses the network: confirm agy still holds this login before saving
  // it, without a second keychain read where a quiet fingerprint answers.
  if (neededLookup && !(await nativeLoginStillMatches(deps, identified.contents, fingerprint))) {
    return { status: 'changed' }
  }
  const latest = await deps.store.read()
  if (latest.accounts.filter((entry) => deps.matches(entry, identified)).length > 1) {
    return { status: 'ambiguous' }
  }
  const saved = await deps.saveCurrentLogin(latest, identified, replacing)
  return saved.savedId
    ? { status: 'saved', vault: saved.vault, current: saved.current, savedId: saved.savedId }
    : { status: 'unidentified' }
}

/** `mayPrompt: false` (a chat start) never waits on a keychain dialog: it skips the restore while
 *  other account work runs, reads agy's login only briefly, and not again once that failed. */
export async function prepareAntigravityLoginForLaunch(
  deps: AntigravityLaunchPrepareDeps,
  options: { mayPrompt?: boolean; quiet?: boolean } = {}
): Promise<string | null> {
  const seen: AntigravityLoginEvidence = {}
  try {
    return await prepareLogin(deps, options, seen)
  } catch (error) {
    throw new AntigravityLaunchRestoreError(
      error,
      await deps.logins.holderAfterFailure(seen).catch(() => null)
    )
  }
}

async function prepareLogin(
  deps: AntigravityLaunchPrepareDeps,
  { mayPrompt = true, quiet = false }: { mayPrompt?: boolean; quiet?: boolean },
  seen: AntigravityLoginEvidence
): Promise<string | null> {
  const early = mayPrompt ? undefined : await deps.backend.readWithoutPrompt?.()
  const settled = await deps.logins.settlesLaunch(early, false)
  if (settled !== null) {
    return settled
  }
  // Nobody asked (`quiet`): a login only a keychain read could name waits for the next launch.
  if (quiet && early && 'fingerprint' in early) {
    return null
  }
  if (early && 'fingerprint' in early && (deps.logins.briefAccessFailed || deps.isPrompting())) {
    throw new Error(
      "Checking agy's login for the selected account could ask for keychain access, so it was left as it is."
    )
  }
  const restore = async (): Promise<string> => {
    const quietNow = await deps.backend.readWithoutPrompt?.()
    const settled = await deps.logins.settlesLaunch(quietNow, true)
    if (settled !== null) {
      return settled
    }
    const { vault, current, fingerprint, identifiedByLookup } = await deps.reconcile(
      undefined,
      quietNow
    )
    seen.login = current
    const selected = vault.accounts.find((account) => account.id === vault.selectedAccountId)
    if (!vault.selectedAccountId || (selected && current && deps.matches(selected, current))) {
      return vault.selectedAccountId ?? ''
    }
    // Each running agy writes its own login back to the one native slot on every token refresh.
    // Exactly one saved account holding it (reconcile just saved it) restores the selection, as
    // best effort as selecting: the native store has no compare-and-swap.
    const holders = current ? vault.accounts.filter((entry) => deps.matches(entry, current)) : []
    const warn = (outcome: string, login = current) =>
      logNativeAccountMismatch(vault.selectedAccountId, selected, login, holders.length, outcome)
    if (!selected || !current || holders.length > 1 || !deps.launchRestore) {
      warn(
        !selected
          ? 'blocked-no-selected'
          : !current
            ? 'blocked-signed-out'
            : holders.length > 1
              ? 'blocked-ambiguous'
              : 'blocked-no-restore'
      )
      throw new Error(NATIVE_ACCOUNT_CHANGED)
    }
    if (deps.launchRestore.signInHoldsLogin()) {
      if (holders.length === 0) {
        warn('blocked-sign-in-in-progress')
      }
      throw new Error('Antigravity sign-in is in progress. Finish it, then launch agy again.')
    }
    if (holders.length === 0) {
      // The login agy is signed in to was never saved: save it instead of blocking the launch,
      // taking over the selection it signed in over, so the launch stays on who agy is.
      const saved = quiet
        ? null
        : await saveUnsavedNativeLogin(deps, current, fingerprint, identifiedByLookup, selected.id)
      if (!saved || saved.status !== 'saved') {
        warn(saved ? `blocked-${saved.status}` : 'blocked-quiet')
        throw new Error(NATIVE_ACCOUNT_CHANGED)
      }
      if (saved.vault.selectedAccountId !== saved.savedId) {
        throw new Error('Antigravity snapshots changed during selection; refresh before retrying.')
      }
      if (fingerprint !== null) {
        await deps.withVaultWrite(async () => {
          await deps.logins.known(await deps.store.read(), fingerprint, true)
        })
      }
      warn('saved-and-launched-native', saved.current)
      return saved.savedId
    }
    // From the write on, what this restore read no longer names agy's login.
    delete seen.login
    await deps.switchNative(selected, current)
    // No vault write: both logins are already saved, and another Mio process selecting meanwhile wins.
    if ((await deps.store.read()).selectedAccountId !== selected.id) {
      throw new Error('Antigravity snapshots changed during selection; refresh before retrying.')
    }
    return selected.id
  }
  // A chat's keychain calls give up early; one the keychain refused or left unanswered stops the
  // next chats asking, while other refusals (a sign-in in progress) don't.
  const chatRestore = () =>
    withBriefKeychainAccess(restore).catch((error: unknown) => {
      deps.logins.briefAccessFailed ||= error instanceof AntigravityKeychainAccessError
      throw error
    })
  return deps.serialize(mayPrompt ? restore : chatRestore, mayPrompt)
}
