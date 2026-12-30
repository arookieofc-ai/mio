/**
 * R39: a Remove that kept a WSL host's server for another Mio leaves that server, and anything a
 * move put on it, running. Undo of such a move must not read the removed host as stopped.
 */
import { join } from 'node:path'
import { z } from 'zod'
import { errorCode } from '../../../shared/errors/errno-code'
import {
  readNodeFileSyncWithinLimit,
  readNodeFileWithinLimit
} from '../../../shared/file-content/node-bounded-file-reader'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import { writeSecureJsonFileWithinLimit } from '../../../shared/secure-storage/bounded-secure-json-file'

const KEPT_FILE = 'mio-wsl-hosts-kept-for-peers.json'
const MAX_KEPT_FILE_BYTES = 64 * 1024

const KeptListSchema = lazyZodSchema(() =>
  z.object({
    version: z.literal(1),
    environmentIds: z.array(z.string().min(1).max(256))
  })
)

function keptFile(userDataPath: string): string {
  return join(userDataPath, KEPT_FILE)
}

function parseKeptList(buffer: Buffer): string[] {
  return KeptListSchema.parse(JSON.parse(buffer.toString('utf8'))).environmentIds
}

function readKeptList(userDataPath: string): string[] {
  try {
    const { buffer } = readNodeFileSyncWithinLimit(keptFile(userDataPath), MAX_KEPT_FILE_BYTES)
    return parseKeptList(buffer)
  } catch (error) {
    if (errorCode(error) === 'ENOENT') {
      return []
    }
    throw error
  }
}

export async function wslHostKeptForPeers(
  userDataPath: string,
  environmentId: string
): Promise<boolean> {
  try {
    const { buffer } = await readNodeFileWithinLimit(keptFile(userDataPath), MAX_KEPT_FILE_BYTES, {
      regularFileOnly: true
    })
    return parseKeptList(buffer).includes(environmentId)
  } catch (error) {
    if (errorCode(error) === 'ENOENT') {
      return false
    }
    // An unreadable list cannot prove the removed server stopped.
    throw error
  }
}

/** Throws when it can't be saved, so the caller doesn't report a plain stop. */
export function recordWslHostKeptForPeers(userDataPath: string, environmentId: string): void {
  const current = readKeptList(userDataPath)
  if (current.includes(environmentId)) {
    return
  }
  writeSecureJsonFileWithinLimit(
    keptFile(userDataPath),
    { version: 1, environmentIds: [...current, environmentId] },
    MAX_KEPT_FILE_BYTES,
    { durable: true }
  )
}

/** A later Remove proved the server stopped: nothing of the host runs on. */
export function forgetWslHostKeptForPeers(userDataPath: string, environmentId: string): void {
  const current = readKeptList(userDataPath)
  if (!current.includes(environmentId)) {
    return
  }
  writeSecureJsonFileWithinLimit(
    keptFile(userDataPath),
    { version: 1, environmentIds: current.filter((id) => id !== environmentId) },
    MAX_KEPT_FILE_BYTES,
    { durable: true }
  )
}
