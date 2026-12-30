import {
  relativePathInsideRoot,
  isPathInsideOrEqual
} from '../../../shared/file-access/cross-platform-path'
import {
  STRUCTURAL_SEARCH_MAX_MATCHES,
  type OpenIdeaStructuralFile,
  type OpenIdeaStructuralOperation,
  type OpenIdeaStructuralResult
} from '../../../shared/rpc-contract/editor/openidea-structural'
import { acquireOpenIdeaProject } from './openidea-project'
import type { OpenIdeaProjectOwner } from './openidea-project-owner'
import { resolveStructuralPath } from './openidea-structural-path'
import {
  searchOpenIdeaStructure,
  structuralMatchDigest,
  compareStructuralPositions
} from './openidea-structural-matches'

const REPLY_BYTES = 1_500_000

export async function runOpenIdeaStructuralSearch(
  binary: string,
  owner: OpenIdeaProjectOwner,
  operation: OpenIdeaStructuralOperation,
  callerSignal?: AbortSignal
): Promise<OpenIdeaStructuralResult> {
  const { root, worktreeId } = owner
  const held = await acquireOpenIdeaProject(binary, owner)
  const { server, project } = held
  const drafts: { id: number; version: number }[] = []
  try {
    if (operation.kind === 'languages') {
      return { kind: 'languages', languages: await server.invoke('structural_languages', {}) }
    }
    const signal = AbortSignal.any([
      AbortSignal.timeout(25_000),
      ...(callerSignal ? [callerSignal] : [])
    ])
    signal.throwIfAborted()
    const directory = operation.directory
      ? await resolveStructuralPath(root, operation.directory, true)
      : null
    for (const draft of operation.drafts) {
      signal.throwIfAborted()
      drafts.push({
        id: await project.documents.retainInspectionDraft(server, {
          ...draft,
          workspace: worktreeId
        }),
        version: draft.version
      })
    }
    const results: OpenIdeaStructuralFile[] = []
    let bytes = 0
    let truncated = false
    const summary = await searchOpenIdeaStructure(
      server,
      directory ? { kind: 'directory', path: directory } : { kind: 'project' },
      {
        language: operation.language,
        pattern: operation.pattern,
        replacement: null,
        maxMatches: STRUCTURAL_SEARCH_MAX_MATCHES
      },
      (file) => {
        const relativePath = relativePathInsideRoot(root, file.path)
        if (!relativePath || (directory && !isPathInsideOrEqual(directory, file.path))) {
          truncated = true
          return
        }
        const matches = file.matches.map(({ range, text, lineText }) => {
          const displayOffset = Math.max(0, range.start.col - 100)
          return {
            range,
            digest: structuralMatchDigest(text),
            lineText: lineText.slice(displayOffset, range.start.col + 240),
            displayOffset
          }
        })
        const result = { relativePath, matches }
        const size = Buffer.byteLength(JSON.stringify(result), 'utf8')
        if (bytes + size > REPLY_BYTES) {
          truncated = true
          return
        }
        bytes += size
        matches.sort((a, b) => compareStructuralPositions(a.range.start, b.range.start))
        results.push(result)
      },
      signal
    )
    signal.throwIfAborted()
    for (const draft of drafts) {
      const current = await server.invoke<{ version: number }>('doc_snapshot', { doc: draft.id })
      if (current.version !== draft.version) {
        throw new Error('A workspace draft changed during structural search. Search again.')
      }
    }
    const validated: OpenIdeaStructuralFile[] = []
    for (const file of results) {
      signal.throwIfAborted()
      if (await resolveStructuralPath(root, file.relativePath).catch(() => null)) {
        validated.push(file)
      } else {
        truncated = true
      }
    }
    return {
      kind: 'matches',
      files: validated.sort((a, b) => a.relativePath.localeCompare(b.relativePath)),
      truncated: truncated || summary.limitHit
    }
  } finally {
    await Promise.allSettled(drafts.map(({ id }) => server.invoke('doc_close', { doc: id })))
    held.release()
  }
}
