import { workspaceMethod } from '../method-by-permission'
import { isPwshAvailableAsync } from '../../../../pty/shell-startup/pwsh'
import { isWslAvailableAsync } from '../../../../wsl/discovery/wsl-availability'
import { listWslDistrosAsync } from '../../../../wsl/discovery/distro-catalog'
import { confirmUnregisteredWslDistro } from '../../../../wsl/discovery/wsl-distro-registration-check'
import { isGitBashAvailable } from '../../../../pty/shell-startup/git-bash'
import { resolveNiubashPath } from '../../../../niubash'
import { ConfirmUnregisteredWslDistroParams } from '../../../../../shared/rpc-contract/host-management/confirm-unregistered-wsl-distro-params'

export const HOST_CAPABILITY_METHODS = [
  workspaceMethod(
    'host.niubash.isAvailable',
    null,
    async () => (await resolveNiubashPath()) !== null
  ),
  workspaceMethod('host.platform', null, async () => ({ platform: process.platform })),
  // Paired capability reads must not block this host's main loop with synchronous wsl.exe/pwsh.exe probes (up to 5s).
  workspaceMethod('host.wsl.isAvailable', null, async () => isWslAvailableAsync()),
  workspaceMethod('host.wsl.listDistros', null, async () => listWslDistrosAsync()),
  workspaceMethod(
    'host.wsl.confirmUnregisteredDistro',
    ConfirmUnregisteredWslDistroParams,
    async ({ distro }) => confirmUnregisteredWslDistro(distro)
  ),
  workspaceMethod('host.pwsh.isAvailable', null, async () => isPwshAvailableAsync()),
  workspaceMethod('host.gitBash.isAvailable', null, async () => isGitBashAvailable())
]
