import type { OpenIdeaTextEdit } from '../../../shared/rpc-contract/editor/openidea-document'
import type {
  OpenIdeaSaveTextAction,
  OpenIdeaSaveTextResult
} from '../../../shared/rpc-contract/editor/openidea-save-text'
import { acquireOpenIdeaProject } from './openidea-project'
import type { OpenIdeaProjectOwner } from './openidea-project-owner'

async function organizeSaveImports(
  held: Awaited<ReturnType<typeof acquireOpenIdeaProject>>,
  path: string,
  text: string,
  workspace: string,
  signal?: AbortSignal
): Promise<OpenIdeaSaveTextResult> {
  const { project, server } = held
  const opened = await project.documents.run(server, path, { kind: 'open', text }, workspace)
  if (opened.kind === 'opened') {
    const { handle, version } = opened
    try {
      signal?.throwIfAborted()
      const result = await project.documents.run(
        server,
        path,
        { kind: 'organizeImports', handle, version },
        workspace
      )
      return result.kind === 'textEdits' ? result : { kind: 'unavailable' }
    } finally {
      await project.documents
        .run(server, path, { kind: 'close', handle }, workspace)
        .catch(() => {})
    }
  }
  // A different live draft owns the document. Ask for edits against the supplied text in isolation.
  signal?.throwIfAborted()
  const channel = server.outputChannel(() => {})
  try {
    const edits = await server.invoke<OpenIdeaTextEdit[]>('lsp_source_action_text', {
      path,
      text,
      kind: 'source.organizeImports',
      request: channel.id
    })
    return { kind: 'textEdits', edits }
  } finally {
    channel.dispose()
  }
}

export async function prepareOpenIdeaSaveText(
  binary: string,
  owner: OpenIdeaProjectOwner,
  path: string,
  text: string,
  action: OpenIdeaSaveTextAction,
  signal?: AbortSignal
): Promise<OpenIdeaSaveTextResult> {
  signal?.throwIfAborted()
  const held = await acquireOpenIdeaProject(binary, owner)
  try {
    const status = await held.server.invoke<{ trusted: boolean }>('project_trust_status', {
      path: owner.root
    })
    if (!status.trusted) {
      return { kind: 'unavailable' }
    }
    signal?.throwIfAborted()
    if (action === 'organizeImports') {
      return await organizeSaveImports(held, path, text, owner.worktreeId, signal)
    }
    const edits = await held.server.invoke<OpenIdeaTextEdit[]>('lsp_format_text', {
      path,
      text,
      options: { tabSize: 2, insertSpaces: true }
    })
    return { kind: 'textEdits', edits }
  } finally {
    held.release()
  }
}
