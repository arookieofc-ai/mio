import type {
  WslDistroHolder,
  WslDistroHolderEnsureResult
} from '../discovery/wsl-distro-holder-types'
import { WslMiodNotInstalledError } from './wsl-miod-connection-errors'

export async function refuseUninstalled(
  distro: string,
  { requireInstalled }: { requireInstalled?: boolean },
  holder: Pick<WslDistroHolder, 'release'>,
  { holder: held }: { holder: WslDistroHolderEnsureResult['outcome'] },
  { activationRecord }: { activationRecord: { active: string | null } }
): Promise<void> {
  if (!requireInstalled || activationRecord.active) {
    return
  }
  if (held === 'spawned') {
    await holder.release(distro).catch(() => {})
  }
  throw new WslMiodNotInstalledError(distro)
}
