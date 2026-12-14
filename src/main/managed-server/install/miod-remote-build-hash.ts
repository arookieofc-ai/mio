import { MIOD_LAUNCHER_FILENAME } from '../../../shared/remote-runtime/miod-distribution/miod-artifacts'
import { quotePosixShell } from '../../../shared/shell/launch/shell-argument-quoting'
import { execMiodRemote, type MiodRemoteExecTarget } from './miod-remote-runtime-control'
import { miodWindowsSlotOpCommand } from './miod-remote-windows-node'
import { remoteSha256Command } from './remote-sha256-command'
import { MIOD_BUILD_HASH_MARKER as BUILD_HASH_MARKER } from '../host-state/miod-windows-host-script'
import {
  isWindowsRemoteHost,
  joinRemotePath,
  type RemoteHostPlatform
} from '../../ssh/remote-host/ssh-remote-platform'

export async function readRemoteMiodBuildHash(
  target: MiodRemoteExecTarget,
  remoteInstallDir: string
): Promise<string> {
  const output = await execMiodRemote(
    target,
    remoteMiodBuildHashCommand(target.host, remoteInstallDir)
  )
  const match = output.match(new RegExp(`${BUILD_HASH_MARKER}\\s+([a-fA-F0-9]{16})`, 'u'))
  if (!match?.[1]) {
    throw new Error('Could not verify the installed miod build hash.')
  }
  return match[1].toLowerCase()
}

export function remoteMiodBuildHashCommand(
  host: RemoteHostPlatform,
  remoteInstallDir: string
): string {
  if (isWindowsRemoteHost(host)) {
    return miodWindowsSlotOpCommand(host, remoteInstallDir, 'build-hash', [
      joinRemotePath(host, remoteInstallDir, MIOD_LAUNCHER_FILENAME)
    ])
  }
  const path = quotePosixShell(joinRemotePath(host, remoteInstallDir, MIOD_LAUNCHER_FILENAME))
  return [
    `[ -f ${path} ] && [ -r ${path} ] || exit 1;`,
    `mio_hash=$(${remoteSha256Command(path)});`,
    `case "$mio_hash" in [0-9a-fA-F][0-9a-fA-F]*) printf '%s %.16s\\n' ${quotePosixShell(BUILD_HASH_MARKER)} "$mio_hash";; esac`
  ].join(' ')
}
