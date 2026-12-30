import { randomUUID } from 'node:crypto'
import { lstat, realpath } from 'node:fs/promises'
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path'
import { runKeyedSerializedOperation } from '../../../shared/concurrency/keyed-serialized-operations'
import type {
  FileMoveOperation,
  FileMoveResult
} from '../../../shared/rpc-contract/editor/openidea-file-move'
import { normalizeRuntimeRelativePath } from '../../runtime/files/paths/runtime-relative-paths'
import { acquireOpenIdeaProject } from './openidea-project'
import { openIdeaProjectKey, type OpenIdeaProjectOwner } from './openidea-project-owner'
import { OpenIdeaWorkspaceEdit, type WorkspaceEdit } from './openidea-workspace-edit'
import { openIdeaErrorDetails, type startOpenIdeaServer } from './openidea-server'

type Host = ReturnType<typeof startOpenIdeaServer>
type FileMoveRecord = {
  owner: string
  from: string
  to: string
  paths: string[]
  disk: Host
  edit: WorkspaceEdit
  revision: number
  history?: number
  release: () => void
  expires: NodeJS.Timeout
}
const records = new Map<string, FileMoveRecord>()
const queue = new Map<string, Promise<void>>()
const lifetime = 15 * 60_000

async function checkPath(root: string, path: string) {
  const within = relative(root, path)
  if (
    !within ||
    isAbsolute(within) ||
    within.split(sep).some((part) => part === '..' || part.toLowerCase() === '.git')
  ) {
    throw new Error('Invalid IDE refactoring path')
  }
  const parent = await realpath(dirname(path))
  if (relative(parent, dirname(path)) !== '') {
    throw new Error('The refactoring path crosses a linked directory.')
  }
  const stat = await lstat(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') {
      throw error
    }
    return undefined
  })
  if (stat?.isSymbolicLink()) {
    throw new Error('The refactoring path is a symbolic link.')
  }
  return stat
}

function discard(id: string) {
  const record = records.get(id)
  if (record) {
    records.delete(id)
    clearTimeout(record.expires)
    record.release()
  }
}

async function preview(
  binary: string,
  owner: OpenIdeaProjectOwner,
  key: string,
  op: Extract<FileMoveOperation, { kind: 'preview' }>
): Promise<FileMoveResult> {
  const root = owner.root
  const absolute = (path: string) => resolve(root, normalizeRuntimeRelativePath(path, root))
  const from = absolute(op.from)
  const to = absolute(op.to)
  // A linked entry and a case-only rename use the explorer's existing filesystem operation.
  if (
    relative(from, to) === '' ||
    (await lstat(from)).isSymbolicLink() ||
    relative(await realpath(dirname(from)), dirname(from)) !== '' ||
    relative(root, from)
      .split(sep)
      .some((part) => part.toLowerCase() === '.git')
  ) {
    return { kind: 'plain' }
  }
  const source = await checkPath(root, from)
  if (!source?.isFile() && !source?.isDirectory()) {
    throw new Error('The source no longer exists.')
  }
  if (await checkPath(root, to)) {
    throw new Error('The destination already exists.')
  }
  const drafts = new Set(await Promise.all(op.drafts.map((path) => realpath(absolute(path)))))
  const held = await acquireOpenIdeaProject(binary, owner)
  try {
    const moves = [{ from, to }]
    const result = await held.server.invoke<{ edit: WorkspaceEdit; errors: string[] }>(
      'refactor_file_move_edits',
      { moves, request: held.project.nextRequest++ }
    )
    if (!result.edit.files.length) {
      return { kind: 'plain', warnings: result.errors }
    }
    const preview = await OpenIdeaWorkspaceEdit.prepare(root, result.edit)
    const paths = [from, to]
    for (const entry of result.edit.files) {
      if (entry.kind !== 'edit') {
        throw new Error('Unexpected resource operation in file references.')
      }
      await checkPath(root, resolve(entry.path))
      paths.push(resolve(entry.path))
    }
    // The editor owns dirty drafts. A separate document session commits only on-disk changes.
    const disk = await acquireOpenIdeaProject(binary, {
      ...owner,
      caller: JSON.stringify(['file-move-disk', key])
    })
    let retained = false
    try {
      const resource = await disk.server.invoke<WorkspaceEdit>('prepare_workspace_edit', {
        edit: { files: [{ kind: 'rename', from, to }] }
      })
      const files = result.edit.files.flatMap((file) =>
        file.kind === 'edit' && !drafts.has(resolve(file.path)) ? [{ ...file, version: null }] : []
      )
      const edit: WorkspaceEdit = {
        files: [...files, ...resource.files],
        preconditions: [
          ...result.edit.preconditions.filter((c) => !drafts.has(resolve(c.path))),
          ...resource.preconditions
        ]
      }
      const ticket = randomUUID()
      const owned = Array.from(records).filter(([, record]) => record.owner === key)
      if (owned.length >= 32) {
        discard(owned[0][0])
      }
      const expires = setTimeout(() => discard(ticket), lifetime)
      expires.unref()
      records.set(ticket, {
        owner: key,
        from,
        to,
        paths,
        disk: disk.server,
        edit,
        revision: 0,
        release: disk.release,
        expires
      })
      retained = true
      return { kind: 'preview', ticket, files: preview.files, warnings: result.errors }
    } finally {
      if (!retained) {
        disk.release()
      }
    }
  } finally {
    held.release()
  }
}

async function transition(record: FileMoveRecord, root: string, revision: number) {
  if (record.revision === revision + 1) {
    return
  }
  if (record.revision !== revision) {
    throw new Error('The refactoring history changed.')
  }
  for (const path of record.paths) {
    const tail = relative(record.from, path)
    const moved =
      revision % 2 === 1 &&
      tail &&
      tail !== '..' &&
      !tail.startsWith(`..${sep}`) &&
      !isAbsolute(tail)
    await checkPath(root, moved ? resolve(record.to, tail) : path)
  }
  if (revision === 0) {
    if (await checkPath(root, record.to)) {
      throw new Error('The destination already exists.')
    }
    const history: number[] = []
    const sub = record.disk.onEvent<{
      type: string
      id: number
      byAgent: boolean
      moves: { from: string; to: string }[]
    }>(({ window, event }) => {
      if (
        window === 'main' &&
        event.type === 'workspaceEditApplied' &&
        !event.byAgent &&
        event.moves.some(
          (m) => relative(record.from, m.from) === '' && relative(record.to, m.to) === ''
        )
      ) {
        history.push(event.id)
      }
    })
    try {
      await record.disk.invoke('apply_workspace_edit', { edit: record.edit })
    } finally {
      sub.dispose()
    }
    record.history = history.length === 1 ? history[0] : undefined
  } else {
    if (record.history === undefined) {
      throw new Error('The refactoring undo record is unavailable.')
    }
    await record.disk.invoke(revision % 2 ? 'undo_workspace_edit' : 'redo_workspace_edit', {
      id: record.history
    })
  }
  record.revision++
}

export function runFileMove(
  binary: string,
  owner: OpenIdeaProjectOwner,
  operation: FileMoveOperation
): Promise<FileMoveResult> {
  const key = openIdeaProjectKey(owner)
  return runKeyedSerializedOperation(queue, key, async () => {
    if (operation.kind === 'preview') {
      return preview(binary, owner, key, operation)
    }
    const record = records.get(operation.ticket)
    if (!record || record.owner !== key) {
      throw new Error('The file refactoring has expired.')
    }
    if (operation.kind === 'status') {
      return { kind: 'revision', revision: record.revision } as const
    }
    if (operation.kind === 'discard') {
      discard(operation.ticket)
      return { kind: 'discarded' } as const
    }
    record.expires.refresh()
    try {
      await transition(record, owner.root, operation.revision)
    } catch (error) {
      // The engine validates fingerprints before a write and rolls failed transactions back.
      const details = openIdeaErrorDetails(error)
      if (details?.kind === 'outOfSync' || details?.kind === 'alreadyExists') {
        return { kind: 'refused', reason: details.message } as const
      }
      throw error
    }
    return { kind: 'revision', revision: record.revision } as const
  })
}
