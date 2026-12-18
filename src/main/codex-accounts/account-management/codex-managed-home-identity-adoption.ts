import { parseWslUncPath } from '../../../shared/file-access/wsl-paths'
import type { CodexManagedAccount } from '../../../shared/agent-accounts/managed-account-types'
import type { GlobalSettings } from '../../../shared/settings/global-settings-types'
import type { CodexAuthIdentity } from '../credentials/codex-auth-identity'
import { codexAuthIdentityContradictsAccount } from '../credentials/codex-auth-identity'

export async function adoptCodexManagedHomeIdentities({
  accounts,
  readIdentityFromHostHome,
  saveSettings
}: {
  accounts: readonly CodexManagedAccount[]
  readIdentityFromHostHome: (
    managedHomePath: string,
    expectedAccountId: string
  ) => CodexAuthIdentity | Promise<CodexAuthIdentity>
  saveSettings: (patch: Partial<GlobalSettings>) => void
}): Promise<void> {
  const updates = new Map<string, CodexAuthIdentity>()
  await Promise.all(
    accounts.map(async (account) => {
      if (
        account.apiAccount ||
        account.managedHomeRuntime === 'wsl' ||
        parseWslUncPath(account.managedHomePath)
      ) {
        return
      }
      try {
        const identity = await readIdentityFromHostHome(account.managedHomePath, account.id)
        if (identity.email && codexAuthIdentityContradictsAccount(identity, account)) {
          updates.set(account.id, identity)
        }
      } catch {}
    })
  )
  if (updates.size === 0) {
    return
  }
  let changed = false
  const nextAccounts = accounts.map((account) => {
    const identity = updates.get(account.id)
    if (!identity?.email || !codexAuthIdentityContradictsAccount(identity, account)) {
      return account
    }
    changed = true
    return {
      ...account,
      email: identity.email,
      providerAccountId: identity.providerAccountId,
      workspaceLabel: identity.workspaceLabel,
      workspaceAccountId: identity.workspaceAccountId,
      updatedAt: Date.now()
    }
  })
  if (changed) {
    saveSettings({ codexManagedAccounts: nextAccounts })
  }
}
