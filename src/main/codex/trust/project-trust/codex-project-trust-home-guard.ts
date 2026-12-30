import { resolveHostCodexManagedHomeVerdict } from '../../../codex-accounts/managed-homes/host-codex-managed-home-ownership'
import type { NamedCodexHomeGuard } from './codex-project-trust-worker-protocol'

export function assertNamedCodexHome({
  account,
  managedAccountsRoot,
  systemHome
}: NamedCodexHomeGuard): void {
  const candidatePath = account.managedHomePath
  if (
    resolveHostCodexManagedHomeVerdict({
      candidatePath,
      managedAccountsRoot,
      systemCodexHomePath: systemHome,
      expectedAccountId: account.id
    }).kind !== 'owned'
  ) {
    throw new Error('Managed Codex home ownership check failed')
  }
}
