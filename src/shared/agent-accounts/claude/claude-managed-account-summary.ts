import type { ClaudeManagedAccount, ClaudeManagedAccountSummary } from '../managed-account-types'
import {
  getManagedAccountDisplayName,
  type ManagedAccountDisplayNames
} from '../managed-account-display-names'

export function toClaudeManagedAccountSummary(
  account: ClaudeManagedAccount,
  names?: ManagedAccountDisplayNames
): ClaudeManagedAccountSummary {
  const displayName = getManagedAccountDisplayName(names, 'claude', account.id)
  return {
    id: account.id,
    email: account.email,
    ...(account.apiAccount ? { apiAccount: true } : {}),
    ...(account.apiServiceId ? { apiServiceId: account.apiServiceId } : {}),
    ...(account.magpieSourceId ? { magpieSourceId: account.magpieSourceId } : {}),
    ...(displayName ? { displayName } : {}),
    managedAuthRuntime: account.managedAuthRuntime ?? 'host',
    wslDistro: account.wslDistro ?? null,
    authMethod: account.authMethod ?? 'unknown',
    organizationUuid: account.organizationUuid ?? null,
    organizationName: account.organizationName ?? null,
    createdAt: account.createdAt,
    updatedAt: account.updatedAt,
    lastAuthenticatedAt: account.lastAuthenticatedAt
  }
}
