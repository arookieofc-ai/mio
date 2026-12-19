import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { writeFileAtomicallyAsync } from '../../../filesystem/atomic-file-publication-async'
import { getHistorySessionDirName } from './history-paths'
import { isValidTerminalHistorySize } from '../restoration/terminal-history-dimensions'
import { readTerminalHistoryJsonAsync } from './terminal-history-file-reader'
import { TERMINAL_HISTORY_META_MAX_BYTES } from './terminal-history-file-limits'
import {
  PRIVATE_FILE_MODE,
  tightenPathModeAsync
} from '../../endpoint/publication/daemon-private-file-modes'

export type SessionMeta = {
  cwd: string
  cols: number
  rows: number
  startedAt: string
  endedAt: string | null
  exitCode: number | null
  /** Absent from an older daemon's sessions (daemon-history-replay-pty.ts). */
  resizeModel?: string
  /** Latest probed process cwd since the last checkpoint, for shells without OSC 7. */
  lastProbedCwd?: string
}

export type SessionMetaRead =
  | { status: 'missing' }
  | { status: 'readable'; meta: SessionMeta }
  | { status: 'unreadable' }

export async function readTerminalHistoryMeta(
  basePath: string,
  sessionId: string
): Promise<SessionMetaRead> {
  const metaPath = join(basePath, getHistorySessionDirName(sessionId), 'meta.json')
  try {
    const meta = await readTerminalHistoryJsonAsync<unknown>(
      metaPath,
      TERMINAL_HISTORY_META_MAX_BYTES
    )
    return isSessionMeta(meta) ? { status: 'readable', meta } : { status: 'unreadable' }
  } catch (err) {
    if (typeof err === 'object' && err !== null && 'code' in err && err.code === 'ENOENT') {
      return { status: 'missing' }
    }
    return { status: 'unreadable' }
  }
}

export async function readTerminalHistoryMetaFromDir(dir: string): Promise<SessionMeta | null> {
  try {
    return JSON.parse(await readFile(join(dir, 'meta.json'), 'utf-8'))
  } catch {
    return null
  }
}

/** A new session's meta, stamped with the resize model of the daemon hosting it. */
export function newTerminalHistoryMeta(
  opts: Pick<SessionMeta, 'cwd' | 'cols' | 'rows'>,
  resizeModel: string | null
): SessionMeta {
  return {
    cwd: opts.cwd,
    cols: opts.cols,
    rows: opts.rows,
    startedAt: new Date().toISOString(),
    endedAt: null,
    exitCode: null,
    ...(resizeModel ? { resizeModel } : {})
  }
}

const metaWriteQueueByDir = new Map<string, Promise<void>>()

function enqueueMetaWrite(dir: string, work: () => Promise<void>): Promise<void> {
  const previous = metaWriteQueueByDir.get(dir) ?? Promise.resolve()
  const next = previous.then(work)
  const settled = next
    .catch(() => {})
    .finally(() => {
      if (metaWriteQueueByDir.get(dir) === settled) {
        metaWriteQueueByDir.delete(dir)
      }
    })
  metaWriteQueueByDir.set(dir, settled)
  return next
}

async function writeMetaFile(dir: string, meta: SessionMeta): Promise<void> {
  const metaPath = join(dir, 'meta.json')
  // A write that stops partway (full disk, crash) leaves truncated JSON that reads back unreadable.
  await writeFileAtomicallyAsync(metaPath, JSON.stringify(meta, null, 2), {
    mode: PRIVATE_FILE_MODE
  })
  // Creation modes do not tighten existing files from older daemons.
  await tightenPathModeAsync(metaPath, PRIVATE_FILE_MODE)
}

/** Restamps the model a fresh log is recorded against; null drops it (an older daemon). */
export function stampTerminalHistoryResizeModel(
  dir: string,
  resizeModel: string | null
): Promise<void> {
  return enqueueMetaWrite(dir, async () => {
    const meta = await readTerminalHistoryMetaFromDir(dir)
    if (!meta || meta.resizeModel === (resizeModel ?? undefined)) {
      return
    }
    const { resizeModel: _previous, ...rest } = meta
    await writeMetaFile(dir, resizeModel ? { ...rest, resizeModel } : rest)
  })
}

export function writeTerminalHistoryMeta(dir: string, meta: SessionMeta): Promise<void> {
  return enqueueMetaWrite(dir, () => writeMetaFile(dir, meta))
}

export function updateTerminalHistoryMeta(
  dir: string,
  updates: Partial<SessionMeta>
): Promise<void> {
  return enqueueMetaWrite(dir, async () => {
    const meta = await readTerminalHistoryMetaFromDir(dir)
    if (!meta) {
      return
    }
    Object.assign(meta, updates)
    await writeMetaFile(dir, meta)
  })
}

export function updateTerminalHistoryProbedCwd(dir: string, cwd: string | null): Promise<void> {
  return enqueueMetaWrite(dir, () => applyProbedCwdUpdate(dir, cwd))
}

async function applyProbedCwdUpdate(dir: string, cwd: string | null): Promise<void> {
  const metaPath = join(dir, 'meta.json')
  let meta: SessionMeta
  try {
    meta = JSON.parse(await readFile(metaPath, 'utf-8'))
  } catch {
    return
  }
  if (cwd === null) {
    if (meta.lastProbedCwd === undefined) {
      return
    }
    const { lastProbedCwd: _previous, ...rest } = meta
    await writeMetaFile(dir, rest)
    return
  }
  if (meta.endedAt !== null || meta.lastProbedCwd === cwd) {
    return
  }
  await writeMetaFile(dir, { ...meta, lastProbedCwd: cwd })
}

function isSessionMeta(value: unknown): value is SessionMeta {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false
  }
  const meta = value as Partial<SessionMeta>
  return (
    typeof meta.cwd === 'string' &&
    typeof meta.startedAt === 'string' &&
    isValidTerminalHistorySize(meta.cols, meta.rows) &&
    (meta.endedAt === null || typeof meta.endedAt === 'string') &&
    (meta.exitCode === null || typeof meta.exitCode === 'number') &&
    (meta.resizeModel === undefined || typeof meta.resizeModel === 'string') &&
    (meta.lastProbedCwd === undefined || typeof meta.lastProbedCwd === 'string')
  )
}
