import { watch } from 'node:fs'
import { mkdir, open } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname } from 'node:path'
import {
  decideWindowsInstallLockHold,
  isProcessAlive,
  parseWindowsInstallLockPid,
  windowsInstallLockPath,
  windowsLocalAppDataRoot
} from '../../../shared/remote-runtime/serve-supervisor/serve-bundle-coordination'
import type { MiodBrowserInstallParkHandle } from './miod-browser-install-park'

async function readWindowsInstallLock(
  lockPath: string
): Promise<{ pid: number; mtimeMs: number } | null> {
  let handle: Awaited<ReturnType<typeof open>> | null = null
  try {
    handle = await open(lockPath, 'r')
    const stat = await handle.stat()
    if (!stat.isFile() || stat.size === 0 || stat.size > 64) {
      return null
    }
    const pid = parseWindowsInstallLockPid(await handle.readFile('utf8'))
    return pid === null ? null : { pid, mtimeMs: stat.mtimeMs }
  } catch {
    return null
  } finally {
    await handle?.close().catch(() => undefined)
  }
}

async function watchWindowsInstallLock(
  lockPath: string,
  onChange: () => void,
  onError: () => void
): Promise<(() => void) | null> {
  const dir = dirname(lockPath)
  const lockName = basename(lockPath).toLowerCase()
  try {
    await mkdir(dir, { recursive: true })
    const watcher = watch(dir, { persistent: false }, (_event, filename) => {
      if (!filename || String(filename).toLowerCase() === lockName) {
        onChange()
      }
    })
    watcher.on('error', () => {
      watcher.close()
      onError()
    })
    return () => watcher.close()
  } catch {
    return null
  }
}

/** Open the async Windows NSIS install lock for miod's browser sidecar; null off Windows. */
export function openWindowsBrowserInstallPark(input: {
  env?: NodeJS.ProcessEnv
  platform?: NodeJS.Platform
  now?: () => number
}): MiodBrowserInstallParkHandle | null {
  if ((input.platform ?? process.platform) !== 'win32') {
    return null
  }
  const lockPath = windowsInstallLockPath(windowsLocalAppDataRoot(homedir(), input.env))
  const now = input.now ?? Date.now
  return {
    heartbeat: () => {},
    unregister: () => {},
    pendingPark: () => null,
    ack: () => {},
    holds: async () => {
      const lock = await readWindowsInstallLock(lockPath)
      return (
        decideWindowsInstallLockHold(lock, {
          now: now(),
          installerAlive: lock ? isProcessAlive(lock.pid) : false
        }) === 'hold'
      )
    },
    watch: (onChange, onError) => watchWindowsInstallLock(lockPath, onChange, onError)
  }
}
