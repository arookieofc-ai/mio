import { accountDistroKey } from './agent-accounts/runtime-selection'

export type ClaudeAccountIdentity = {
  apiAccount?: true
  email?: string | null
  organizationUuid?: string | null
  managedAuthRuntime?: 'host' | 'wsl'
  wslDistro?: string | null
}

export function claudeAccountIdentityKey(account: ClaudeAccountIdentity): string | null {
  const email = account.email?.trim().toLowerCase()
  if (account.apiAccount || !email) {
    return null
  }
  return JSON.stringify([
    email,
    account.organizationUuid?.trim() || null,
    account.managedAuthRuntime ?? 'host',
    account.managedAuthRuntime === 'wsl' ? accountDistroKey(account.wslDistro) : null
  ])
}
