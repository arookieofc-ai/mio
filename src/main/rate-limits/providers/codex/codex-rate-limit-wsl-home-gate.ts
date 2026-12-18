import type { CodexAccountSelectionTarget } from '../../../../shared/agent-accounts/codex/codex-selection-lane'
import { parseWslUncPath } from '../../../../shared/file-access/wsl-paths'
import type { CodexRateLimitHomeResolution } from '../../../codex-accounts/runtime-home/runtime-home-service-types'
import { CodexManagedHomePath } from '../../../codex-accounts/managed-homes/codex-managed-home-path'
import { isWslDistroRunning } from '../../../wsl/discovery/wsl-background-distro-gate'
import { resolveWslDefaultDistro } from '../../../wsl/discovery/wsl-default-distro'

type CodexRateLimitHomeSource = {
  prepareForRateLimitFetch: (
    target?: CodexAccountSelectionTarget,
    pinnedWslDistro?: string
  ) => CodexRateLimitHomeResolution
}

type WslHomeGateDeps = {
  defaultDistro: () => Promise<string | null>
  isRunning: (distro: string) => Promise<boolean>
}

const defaultDeps: WslHomeGateDeps = {
  // The exec gate's default (registry, then `--list`), so a set-default can't split them.
  defaultDistro: async () => {
    const distro = await resolveWslDefaultDistro()
    return typeof distro === 'string' ? distro : null
  },
  isRunning: (distro) => isWslDistroRunning(distro)
}

/**
 * A background quota poll never starts a stopped distro (E9). The distro is resolved once, gated,
 * then pinned for the home lookup, so the probe can't run in a distro it didn't read.
 */
export async function resolveCodexRateLimitHomeUnlessStopped(
  source: CodexRateLimitHomeSource,
  target: CodexAccountSelectionTarget | undefined,
  deps: WslHomeGateDeps = defaultDeps
): Promise<CodexRateLimitHomeResolution> {
  if (target?.runtime !== 'wsl') {
    return source.prepareForRateLimitFetch(target)
  }
  if (process.platform !== 'win32') {
    return { kind: 'skip' }
  }
  const distro = target.wslDistro?.trim() || (await deps.defaultDistro())
  if (!distro || !(await deps.isRunning(distro))) {
    return { kind: 'skip' }
  }
  const resolution = source.prepareForRateLimitFetch(target, distro)
  // A missing path falls back to host credentials. Only the gated distro is safe to read.
  if (
    resolution.kind !== 'ready' ||
    !resolution.codexHomePath ||
    parseWslUncPath(resolution.codexHomePath)?.distro.toLowerCase() !== distro.toLowerCase()
  ) {
    return { kind: 'skip' }
  }
  if (resolution.readingAccount) {
    try {
      await new CodexManagedHomePath().assert(
        resolution.codexHomePath,
        resolution.readingAccount.accountId
      )
    } catch {
      return { kind: 'skip' }
    }
  }
  return resolution
}
