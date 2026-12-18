import { basename, posix } from 'node:path'
import type { ClaudeManagedAccount } from '../../../../shared/agent-accounts/managed-account-types'
import { accountDistroKey } from '../../../../shared/agent-accounts/runtime-selection'
import { parseWslUncPath } from '../../../../shared/file-access/wsl-paths'
import { describeClaudeProfile, type ClaudeProfileDescriptor } from '../claude-profile-paths'

export function wslClaudeProfile(
  guestHome: string,
  distro: string,
  accountId: string
): { dataRoot: string; profile: ClaudeProfileDescriptor } {
  const dataRoot = posix.join(guestHome, '.local/share/mio')
  const profile = describeClaudeProfile(dataRoot, accountId, {
    executionHostId: 'local',
    runtime: 'wsl',
    distro
  })
  return { dataRoot, profile }
}

/** Keep pointers separate per build; the shell expands guest-home-relative paths without a WSL query. */
export function wslClaudeProfilePointer(hostDataRoot: string): string {
  const build = basename(hostDataRoot).replace(/[^\w.-]/g, '_')
  return `.local/share/mio/claude-profiles/selected-wsl-${build}`
}

/** Legacy layouts contain no managed login and return null. */
export function savedWslClaudeAccountHome(account: {
  id: string
  wslLinuxAuthPath?: string | null
}): string | null {
  const home = account.wslLinuxAuthPath
  return home?.endsWith(`/claude-profiles/${account.id}/home`) ? home : null
}

export function wslClaudeApiHome(account: ClaudeManagedAccount): string {
  const guest = parseWslUncPath(account.managedAuthPath)
  if (
    process.platform !== 'win32' ||
    !guest ||
    !account.wslDistro?.trim() ||
    accountDistroKey(guest.distro) !== accountDistroKey(account.wslDistro) ||
    guest.linuxPath !== savedWslClaudeAccountHome(account)
  ) {
    throw new Error('Invalid WSL Claude API account location.')
  }
  return account.managedAuthPath
}
