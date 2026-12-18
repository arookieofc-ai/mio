import { blockedWslDistroForPath } from '../wsl/filesystem/wsl-unc-access-gate'
import { parseWslUncPath } from '../../shared/file-access/wsl-paths'
import { CodexManagedHomePath } from '../codex-accounts/managed-homes/codex-managed-home-path'
import type { InactiveCodexHome } from './service/service-types'

export type ResolvedCodexManagedHome = { kind: 'ready'; homePath: string } | { kind: 'skip' }

/** A preview is no act on its distro: reading a stopped one's home would boot it (E9). */
export async function inactiveCodexHomeUnlessStopped(
  resolved: ResolvedCodexManagedHome,
  accountId: string
): Promise<InactiveCodexHome> {
  if (resolved.kind !== 'ready' || (await blockedWslDistroForPath(resolved.homePath))) {
    return { kind: 'skip' }
  }
  if (parseWslUncPath(resolved.homePath)) {
    try {
      await new CodexManagedHomePath().assert(resolved.homePath, accountId)
    } catch {
      return { kind: 'skip' }
    }
  }
  return { kind: 'ready', managedHomePath: resolved.homePath }
}
