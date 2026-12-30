import type {
  OpenIdeaFileHistoryOperation,
  OpenIdeaFileHistoryResult,
  OpenIdeaFileRevision
} from '../../../shared/rpc-contract/editor/openidea-file-history'
import { acquireOpenIdeaProject } from './openidea-project'
import type { OpenIdeaProjectOwner } from './openidea-project-owner'

type Entry = OpenIdeaFileRevision & { size: number; kind: 'snapshot' | 'label' }

export async function readOpenIdeaFileHistory(
  binary: string,
  owner: OpenIdeaProjectOwner,
  path: string,
  operation: OpenIdeaFileHistoryOperation
): Promise<OpenIdeaFileHistoryResult> {
  const held = await acquireOpenIdeaProject(binary, owner)
  try {
    const entries = await held.server.invoke<Entry[]>('history_list', { path })
    const snapshots = entries.filter((entry) => entry.kind === 'snapshot')
    if (operation.kind === 'list') {
      return {
        kind: 'list',
        revisions: snapshots.slice(0, 100).map(({ id, timestampMs, label }) => ({
          id,
          timestampMs,
          label
        }))
      }
    }
    const revision = snapshots.find(({ id }) => id === operation.revision)
    if (!revision) {
      throw new Error('This revision is no longer available for the selected file.')
    }
    if (revision.size > 2 * 1024 * 1024) {
      throw new Error('This revision is too large to compare in the editor.')
    }
    const text = await held.server.invoke<string>('history_content', { id: revision.id })
    if (text.length > 1_000_000) {
      throw new Error('This revision is too large to compare in the editor.')
    }
    return { kind: 'read', text }
  } finally {
    held.release()
  }
}
