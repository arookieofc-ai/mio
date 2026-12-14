import { errnoCodeOrUnknown } from '../../../shared/errors/errno-code'
import { parseWslUncPath } from '../../../shared/file-access/wsl-paths'
import { wslDistroNotInstalledMessage } from '../../../shared/remote-runtime/wsl-hosts/wsl-distro-not-installed-refusal'
import {
  WslDistroStoppedError,
  WslDistroUnverifiableError
} from '../filesystem/wsl-unc-access-gate'
import {
  confirmUnregisteredWslDistro,
  type ReadWslDistroRegistrations
} from './wsl-distro-registration-check'

export class WslDistroNotInstalledError extends Error {
  readonly code = 'WSL_DISTRO_NOT_INSTALLED'

  constructor(readonly distro: string) {
    super(wslDistroNotInstalledMessage(distro))
    this.name = 'WslDistroNotInstalledError'
  }
}

const MISSING_PATH_CODES = new Set(['ENOENT', 'EPERM', 'EACCES'])

function unregisteredDistroOf(error: unknown, path: string | undefined): string | null {
  if (error instanceof WslDistroStoppedError || error instanceof WslDistroUnverifiableError) {
    return error.distro
  }
  // Mio's explorer reads the share directly; an unregistered distro answers as a missing path.
  return path && MISSING_PATH_CODES.has(errnoCodeOrUnknown(error))
    ? (parseWslUncPath(path)?.distro ?? null)
    : null
}

/**
 * A background read refused because its distro isn't running: when the registry confirms the
 * distro unregistered, the not-installed refusal instead. Every other failure (a deleted folder,
 * an authorization refusal, a remote host's error) passes through untouched.
 */
export async function explainUnregisteredWslDistroRead(
  error: unknown,
  options: {
    connectionId?: string | null
    path?: string
    read?: ReadWslDistroRegistrations
  } = {}
): Promise<unknown> {
  if (options.connectionId) {
    return error
  }
  const distro = unregisteredDistroOf(error, options.path)
  if (!distro) {
    return error
  }
  return (await confirmUnregisteredWslDistro(distro, options.read))
    ? new WslDistroNotInstalledError(distro)
    : error
}
