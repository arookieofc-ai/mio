/** The distro login's miod public key, read in the distro; the private key never leaves it. */
import type { MiodHostTransport } from '../../managed-server/install/miod-host-transport'
import { execCommand } from '../../ssh/remote-exec/remote-exec-command'
import { miodPublicKeyCommand } from './wsl-host-ssh-miod-conflict'

const READ_PUBLIC_KEY = miodPublicKeyCommand('$HOME')

export async function readWslDistroMiodPublicKey(
  transport: MiodHostTransport,
  signal?: AbortSignal
): Promise<string | null> {
  const key = (await execCommand(transport, READ_PUBLIC_KEY, { signal })).trim()
  return /^[A-Za-z0-9+/]+={0,2}$/.test(key) ? key : null
}
