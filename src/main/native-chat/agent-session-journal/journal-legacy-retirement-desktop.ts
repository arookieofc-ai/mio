import { dirname, relative } from 'node:path'
import type { MiodInstanceLock } from '../../miod/instance-lock/miod-instance-lock-hold'

// Only the desktop launcher's own lock can nominate deletion; other hosts still run the proof.
let desktop: MiodInstanceLock | undefined

export async function setJournalRetirementDesktop(
  lock: MiodInstanceLock,
  desktopChannel: boolean
): Promise<void> {
  desktop = undefined
  if (!desktopChannel) {
    return
  }
  if (process.platform === 'linux') {
    const { isWslGuestProcessAsync } =
      await import('../../wsl/filesystem/wsl-guest-windows-drive-path')
    if (await isWslGuestProcessAsync()) {
      return
    }
  }
  desktop = lock
}

export function journalRetirementDesktop(): MiodInstanceLock | undefined {
  return desktop
}

export function journalRetirementDesktopOwnsProfile(directory: string): boolean {
  const desktopLock = journalRetirementDesktop()
  return desktopLock !== undefined && relative(dirname(desktopLock.path), directory) === ''
}
