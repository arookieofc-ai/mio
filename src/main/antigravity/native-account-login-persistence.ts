import type {
  AntigravityAccountStore,
  AntigravityAccountVault,
  VerifiedAntigravityLogin
} from './native-account-store'
import type { AntigravityNativeCredential } from './native-credential-codec'

export type AntigravityLoginRead = {
  fingerprint: string
  current: AntigravityNativeCredential
}

export async function persistAntigravityLastRead(
  read: AntigravityLoginRead | null,
  deps: {
    current: () => AntigravityLoginRead | null
    store: AntigravityAccountStore
    withVaultWrite: <T>(operation: () => Promise<T>) => Promise<T>
    view: (
      vault: AntigravityAccountVault,
      current: AntigravityNativeCredential
    ) => Omit<VerifiedAntigravityLogin, 'fingerprint'>
    clear: () => void
  }
): Promise<void> {
  if (!read) {
    return
  }
  await deps
    .withVaultWrite(async () => {
      if (deps.current() !== read) {
        return
      }
      const latest = await deps.store.read()
      const next = deps.view(latest, read.current)
      const cached = latest.verifiedLogin
      if (
        cached?.fingerprint !== read.fingerprint ||
        cached.email !== next.email ||
        cached.subject !== next.subject ||
        cached.authMethod !== next.authMethod ||
        cached.accountId !== next.accountId ||
        cached.expiresAt !== next.expiresAt ||
        cached.cannotRefresh !== next.cannotRefresh ||
        cached.expiryRead !== next.expiryRead
      ) {
        latest.verifiedLogin = { fingerprint: read.fingerprint, ...next }
        await deps.store.write(latest)
      }
      if (deps.current() === read) {
        deps.clear()
      }
    })
    .catch(() => undefined)
}
