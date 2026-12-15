import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { acquireMiodInstanceLock } from '../../miod/instance-lock/miod-instance-lock'
import { ownsMiodProfileDirectory } from '../../miod/instance-lock/miod-instance-lock-hold'
import { isWslGuestProcessAsync } from '../../wsl/filesystem/wsl-guest-windows-drive-path'
import {
  journalRetirementDesktop,
  journalRetirementDesktopOwnsProfile,
  setJournalRetirementDesktop
} from './journal-legacy-retirement-desktop'

it('requires the desktop launcher owning this exact profile', async () => {
  const root = mkdtempSync(join(tmpdir(), 'mio-journal-desktop-'))
  const lock = acquireMiodInstanceLock(root, { enforcePrivateDataRoot: false })
  try {
    await setJournalRetirementDesktop(lock, false)
    expect(journalRetirementDesktop()).toBeUndefined()
    expect(journalRetirementDesktopOwnsProfile(root)).toBe(false)
    await setJournalRetirementDesktop(lock, true)
    const guest = process.platform === 'linux' && (await isWslGuestProcessAsync())
    expect(journalRetirementDesktop()).toBe(guest ? undefined : lock)
    expect(journalRetirementDesktopOwnsProfile(root)).toBe(!guest)
    if (!guest) {
      expect(journalRetirementDesktopOwnsProfile(join(root, 'nested'))).toBe(false)
    }
    expect(ownsMiodProfileDirectory(root, lock)).toBe(true)
    expect(ownsMiodProfileDirectory(join(root, 'nested'), lock)).toBe(false)
    if (process.platform === 'linux') {
      vi.stubEnv('WSL_INTEROP', '/run/WSL/fixture')
      const checking = setJournalRetirementDesktop(lock, true)
      expect(journalRetirementDesktop()).toBeUndefined()
      await checking
      expect(journalRetirementDesktop()).toBeUndefined()
    }
    lock.release()
    expect(ownsMiodProfileDirectory(root, lock)).toBe(false)
  } finally {
    vi.unstubAllEnvs()
    await setJournalRetirementDesktop(lock, false)
    lock.release()
    rmSync(root, { recursive: true, force: true })
  }
})
