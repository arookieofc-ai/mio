import { lstat } from 'node:fs/promises'
import { relative, resolve, sep } from 'node:path'
import {
  throwIfSignalAborted,
  waitForPromiseWithSignal
} from '../../../shared/concurrency/abort-signal-reason'
import { relativePathInsideRoot } from '../../../shared/file-access/cross-platform-path'
import type {
  OpenIdeaLocation,
  OpenIdeaOutlineItem
} from '../../../shared/rpc-contract/editor/openidea-document'
import type {
  OpenIdeaFileUsage,
  OpenIdeaFileUsagesResult
} from '../../../shared/rpc-contract/editor/openidea-file-usages'
import { normalizeRuntimeRelativePath } from '../../runtime/files/paths/runtime-relative-paths'
import { acquireOpenIdeaProject } from './openidea-project'
import type { OpenIdeaProjectOwner } from './openidea-project-owner'
import { canonicalProjectPath } from './openidea-project-path'

type Project = Awaited<ReturnType<typeof acquireOpenIdeaProject>>
type References = { locations: OpenIdeaLocation[]; incomplete?: unknown }

const searchDeadlineMs = 12_000
const maxSourceBytes = 1_000_000
const maxSymbols = 40
const maxLocations = 100
const activeScans = new WeakSet<Project['server']>()

function declaredSymbols(items: OpenIdeaOutlineItem[]): OpenIdeaOutlineItem[] {
  return items.flatMap((item) =>
    item.kind === 'package' || item.kind === 'namespace' ? declaredSymbols(item.children) : [item]
  )
}

async function findReferences<T>(
  held: Project,
  method: 'lsp_file_references' | 'lsp_references',
  args: Record<string, unknown>,
  signal: AbortSignal
): Promise<T | null> {
  throwIfSignalAborted(signal)
  const request = held.project.nextRequest++
  const cancel = () => {
    void held.server.invoke('cancel_request', { id: request }, null).catch(() => {})
  }
  signal.addEventListener('abort', cancel, { once: true })
  try {
    return await waitForPromiseWithSignal(
      held.server.invoke<T>(method, { ...args, request }, null),
      signal
    )
  } catch {
    return null
  } finally {
    signal.removeEventListener('abort', cancel)
  }
}

async function scanDocument(
  held: Project,
  root: string,
  file: string,
  doc: number,
  signal: AbortSignal
): Promise<OpenIdeaFileUsagesResult> {
  const usages = new Map<string, OpenIdeaFileUsage>()
  let checked = false
  let incomplete = false
  function record(locations: OpenIdeaLocation[]) {
    checked = true
    for (const location of locations) {
      if (relative(file, location.path) === '') {
        continue
      }
      const relativePath = !location.uri && relativePathInsideRoot(root, location.path)
      if (!relativePath) {
        incomplete = true
        continue
      }
      const position = location.range.start
      const key = JSON.stringify([relativePath, position.line, position.col])
      if (usages.size === maxLocations && !usages.has(key)) {
        incomplete = true
        break
      }
      usages.set(key, { relativePath, position })
    }
  }

  const imports = await findReferences<OpenIdeaLocation[]>(
    held,
    'lsp_file_references',
    { doc },
    signal
  )
  if (imports) {
    record(imports)
  } else if (/\.[cm]?[jt]sx?$/i.test(file)) {
    incomplete = true
  }

  const partial = held.server.outputChannel(() => {})
  try {
    const outline = await waitForPromiseWithSignal(
      held.server.invoke<OpenIdeaOutlineItem[]>('doc_outline', { doc }, null),
      signal
    )
    const symbols = declaredSymbols(outline)
    incomplete ||= symbols.length > maxSymbols
    for (const item of symbols.slice(0, maxSymbols)) {
      if (signal.aborted || usages.size >= maxLocations) {
        incomplete = true
        break
      }
      const references = await findReferences<References>(
        held,
        'lsp_references',
        {
          doc,
          pos: item.selection_range.start,
          includeDeclaration: false,
          projectWide: false,
          libraries: false,
          onPartial: { $channel: partial.id }
        },
        signal
      )
      if (references) {
        record(references.locations)
        incomplete ||= references.incomplete != null
      } else {
        incomplete = true
      }
    }
  } catch {
    incomplete = true
  } finally {
    partial.dispose()
  }

  return checked
    ? {
        kind: 'checked',
        incomplete,
        usages: [...usages.values()].sort(
          (a, b) =>
            a.relativePath.localeCompare(b.relativePath) ||
            a.position.line - b.position.line ||
            a.position.col - b.position.col
        )
      }
    : { kind: 'unavailable' }
}

export async function readOpenIdeaFileUsages(
  binary: string,
  owner: OpenIdeaProjectOwner,
  relativePath: string,
  callerSignal?: AbortSignal
): Promise<OpenIdeaFileUsagesResult> {
  const { root } = owner
  const file = resolve(root, normalizeRuntimeRelativePath(relativePath, root))
  const canonical = await canonicalProjectPath(root, file)
  if (
    relative(file, canonical) ||
    relative(root, file)
      .split(sep)
      .some((part) => part.toLowerCase() === '.git')
  ) {
    return { kind: 'unavailable' }
  }
  const stat = await lstat(file)
  if (!stat.isFile() || stat.size > maxSourceBytes) {
    return { kind: 'unavailable' }
  }
  throwIfSignalAborted(callerSignal)
  const held = await acquireOpenIdeaProject(binary, owner)
  try {
    if (activeScans.has(held.server) || callerSignal?.aborted) {
      return { kind: 'unavailable' }
    }
    activeScans.add(held.server)
    try {
      const { id, version, large } = await held.server.invoke<{
        id: number
        version: number
        large: boolean
      }>('doc_open', { path: file })
      const timeout = AbortSignal.timeout(searchDeadlineMs)
      const signal = callerSignal ? AbortSignal.any([callerSignal, timeout]) : timeout
      try {
        if (large || signal.aborted) {
          return { kind: 'unavailable' }
        }
        const result = await scanDocument(held, root, file, id, signal)
        if (callerSignal?.aborted) {
          return { kind: 'unavailable' }
        }
        const snapshot = await held.server.invoke<{ version: number }>('doc_snapshot', { doc: id })
        return snapshot.version === version ? result : { kind: 'unavailable' }
      } finally {
        await held.server.invoke('doc_close', { doc: id }).catch(() => {})
      }
    } finally {
      activeScans.delete(held.server)
    }
  } finally {
    held.release()
  }
}
