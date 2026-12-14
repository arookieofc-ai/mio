import { promises as fsPromises, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { writeFileAtomically } from '../../../filesystem/atomic-file-publication'
import {
  durableWriteTempPath,
  writeFileDurableIfCurrent
} from '../../../filesystem/durable-file-write'
import { getHistorySessionDirName } from './history-paths'
import { isValidTerminalHistorySize } from '../restoration/terminal-history-dimensions'
import { readTerminalHistoryJson } from './terminal-history-file-reader'
import { TERMINAL_HISTORY_META_MAX_BYTES } from './terminal-history-file-limits'
import { PRIVATE_FILE_MODE } from '../../endpoint/publication/daemon-private-file-modes'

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

export function readTerminalHistoryMeta(basePath: string, sessionId: string): SessionMetaRead {
  const metaPath = join(basePath, getHistorySessionDirName(sessionId), 'meta.json')
  try {
    const meta = readTerminalHistoryJson<unknown>(metaPath, TERMINAL_HISTORY_META_MAX_BYTES)
    return isSessionMeta(meta) ? { status: 'readable', meta } : { status: 'unreadable' }
  } catch (err) {
    if (typeof err === 'object' && err !== null && 'code' in err && err.code === 'ENOENT') {
      return { status: 'missing' }
    }
    return { status: 'unreadable' }
  }
}

export function readTerminalHistoryMetaFromDir(dir: string): SessionMeta | null {
  try {
    return JSON.parse(readFileSync(join(dir, 'meta.json'), 'utf-8'))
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

/** Restamps the model a fresh log is recorded against; null drops it (an older daemon). */
export function stampTerminalHistoryResizeModel(dir: string, resizeModel: string | null): void {
  const meta = readTerminalHistoryMetaFromDir(dir)
  if (!meta || meta.resizeModel === (resizeModel ?? undefined)) {
    return
  }
  const { resizeModel: _previous, ...rest } = meta
  writeTerminalHistoryMeta(dir, resizeModel ? { ...rest, resizeModel } : rest)
}

const probedCwdQueueByDir = new Map<string, Promise<void>>()
const latestSyncMetaByDir = new Map<string, SessionMeta>()

export function writeTerminalHistoryMeta(dir: string, meta: SessionMeta): void {
  const metaPath = join(dir, 'meta.json')
  // A write that stops partway (full disk, crash) leaves truncated JSON that reads back unreadable.
  writeFileAtomically(metaPath, JSON.stringify(meta, null, 2), { mode: PRIVATE_FILE_MODE })
  if (probedCwdQueueByDir.has(dir)) {
    latestSyncMetaByDir.set(dir, { ...meta })
  }
}

export function updateTerminalHistoryMeta(dir: string, updates: Partial<SessionMeta>): void {
  const meta = readTerminalHistoryMetaFromDir(dir)
  if (!meta) {
    return
  }
  Object.assign(meta, updates)
  writeTerminalHistoryMeta(dir, meta)
}

export function updateTerminalHistoryProbedCwd(dir: string, cwd: string | null): Promise<void> {
  const previous = probedCwdQueueByDir.get(dir) ?? Promise.resolve()
  const next = previous.catch(() => {}).then(() => applyProbedCwdUpdate(dir, cwd))
  probedCwdQueueByDir.set(dir, next)
  return next.finally(() => {
    if (probedCwdQueueByDir.get(dir) === next) {
      probedCwdQueueByDir.delete(dir)
      latestSyncMetaByDir.delete(dir)
    }
  })
}

async function applyProbedCwdUpdate(dir: string, cwd: string | null): Promise<void> {
  const metaPath = join(dir, 'meta.json')
  for (let attempt = 0; attempt < 3; attempt++) {
    let snapshot = latestSyncMetaByDir.get(dir)
    const isCurrent = (): boolean => latestSyncMetaByDir.get(dir) === snapshot
    let meta: SessionMeta
    try {
      meta = JSON.parse(await fsPromises.readFile(metaPath, 'utf-8'))
    } catch {
      return
    }
    if (!isCurrent()) {
      continue
    }
    if (cwd === null) {
      if (meta.lastProbedCwd === undefined) {
        return
      }
      delete meta.lastProbedCwd
    } else {
      if (meta.endedAt !== null || meta.lastProbedCwd === cwd) {
        return
      }
      meta.lastProbedCwd = cwd
    }
    const publish = (next: SessionMeta): Promise<boolean> =>
      writeFileDurableIfCurrent(
        durableWriteTempPath(metaPath),
        metaPath,
        JSON.stringify(next, null, 2),
        isCurrent,
        PRIVATE_FILE_MODE
      )
    let published = await publish(meta)
    if (isCurrent()) {
      return
    }
    // An exit or resize can land while rename is in flight. Restore the latest snapshot first.
    while (published && !isCurrent()) {
      snapshot = latestSyncMetaByDir.get(dir)
      if (!snapshot) {
        return
      }
      published = await publish(snapshot)
    }
  }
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
