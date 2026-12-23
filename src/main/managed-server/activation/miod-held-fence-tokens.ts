/** Keep local fence tokens beside the profile to recognize this desktop's exited holders after restart (BUG-23). Lost entries only forfeit early reclaim; they never grant fence authority. */
import { readFile } from 'node:fs/promises'
import { hostname, uptime } from 'node:os'
import { dirname, join } from 'node:path'
import { writeDurableSecureJsonFileAsync } from '../../credentials/credential-file-io'

export const MIOD_HELD_FENCE_TOKENS_FILE_NAME = 'miod-held-fence-tokens.json'
// Older entries are leaks from releases never confirmed; the fence went stale long ago anyway.
const MAX_AGE_MS = 24 * 60 * 60_000
// Boot time from uptime drifts by the clock's resolution; a reboot moves it far more.
const BOOT_TOLERANCE_MS = 60_000

/** `host` and `bootedAt` pin the pid to one machine and one boot: a shared profile dir is not. */
type HeldFence = { token: string; pid: number; host: string; bootedAt: number; at: number }

let file: string | null = null
// Token writes are best effort but must stay ordered: a lost reply can be followed by forget/remember.
let pendingUpdate: Promise<void> = Promise.resolve()

export function initMiodHeldFenceTokenFile(dataFile: string): void {
  file = join(dirname(dataFile), MIOD_HELD_FENCE_TOKENS_FILE_NAME)
}

function bootedAt(): number {
  return Date.now() - uptime() * 1000
}

async function readHeld(path: string): Promise<HeldFence[]> {
  try {
    const parsed: unknown = JSON.parse(await readFile(path, 'utf-8'))
    const fresh = Date.now() - MAX_AGE_MS
    return Array.isArray(parsed)
      ? parsed.filter((entry) => isHeldFence(entry) && entry.at > fresh)
      : []
  } catch {
    return []
  }
}

function isHeldFence(entry: unknown): entry is HeldFence {
  return (
    typeof entry === 'object' &&
    entry !== null &&
    'token' in entry &&
    typeof entry.token === 'string' &&
    'pid' in entry &&
    Number.isSafeInteger(entry.pid) &&
    'host' in entry &&
    typeof entry.host === 'string' &&
    'bootedAt' in entry &&
    typeof entry.bootedAt === 'number' &&
    'at' in entry &&
    typeof entry.at === 'number'
  )
}

async function publishHeld(path: string, next: HeldFence[]): Promise<void> {
  // Stages beside the file and publishes by rename, so a failed write leaves the previous list.
  await writeDurableSecureJsonFileAsync(path, next)
}

function updateHeld(change: (held: HeldFence[]) => HeldFence[] | null): Promise<void> {
  const path = file
  if (!path) {
    return Promise.resolve()
  }
  pendingUpdate = pendingUpdate
    .then(async () => {
      const next = change(await readHeld(path))
      if (next) {
        await publishHeld(path, next)
      }
    })
    .catch((error: unknown) => {
      console.warn(`[miod] Could not update the held fence token file: ${String(error)}`)
    })
  return pendingUpdate
}

/** Remember before sending the lock command so a lost success reply still leaves a provable token. */
export function rememberHeldMiodFence(token: string): Promise<void> {
  return updateHeld((held) => [
    ...held,
    { token, pid: process.pid, host: hostname(), bootedAt: bootedAt(), at: Date.now() }
  ])
}

export function forgetHeldMiodFence(token: string): Promise<void> {
  return updateHeld((held) =>
    held.some((entry) => entry.token === token)
      ? held.filter((entry) => entry.token !== token)
      : null
  )
}

/** Only positively exited holders from this machine/boot qualify; all others may live. */
export async function miodFenceTokensHeldByExitedProcesses(): Promise<string[]> {
  const path = file
  if (!path) {
    return []
  }
  await pendingUpdate
  return (await readHeld(path)).filter(heldByExitedProcess).map((entry) => entry.token)
}

function heldByExitedProcess(entry: HeldFence): boolean {
  if (
    entry.pid === process.pid ||
    entry.host !== hostname() ||
    Math.abs(entry.bootedAt - bootedAt()) > BOOT_TOLERANCE_MS
  ) {
    return false
  }
  try {
    process.kill(entry.pid, 0)
    return false
  } catch (error) {
    return error instanceof Error && 'code' in error && error.code === 'ESRCH'
  }
}
