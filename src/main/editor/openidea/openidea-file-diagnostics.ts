import { runKeyedSerializedOperation } from '../../../shared/concurrency/keyed-serialized-operations'
import type {
  OpenIdeaDiagnostic,
  OpenIdeaDocumentResult
} from '../../../shared/rpc-contract/editor/openidea-document'
import type { startOpenIdeaServer } from './openidea-server'
import { watchPythonStartup } from './openidea-resources'

type Server = ReturnType<typeof startOpenIdeaServer>
type DiagnosticEvent =
  | { type: 'started'; total: number }
  | { type: 'file'; file: { diagnostics: OpenIdeaDiagnostic[] } }
  | { type: 'done'; summary: { files: number; failed: number; cancelled: boolean } }

type InspectionLease = { doc: number; path: string; workspace: string; lastUsed: number }

export type InspectionDraftTarget = {
  workspace: string
  handle: string
  version: number
  path?: string
}

export async function pinInspectionDraft(
  server: Server,
  queues: Map<string, Promise<void>>,
  leases: ReadonlyMap<string, InspectionLease>,
  { workspace, handle, version, path }: InspectionDraftTarget
) {
  const lease = leases.get(handle)
  if (!lease || lease.workspace !== workspace || (path && lease.path !== path)) {
    throw new Error('The inspection draft expired.')
  }
  return runKeyedSerializedOperation(queues, lease.path, async () => {
    if (leases.get(handle) !== lease) {
      throw new Error('The inspection draft expired.')
    }
    lease.lastUsed = Date.now()
    const snapshot = await server.invoke<{ id: number; version: number }>('doc_open', {
      path: lease.path
    })
    if (snapshot.id !== lease.doc || snapshot.version !== version) {
      await server.invoke('doc_close', { doc: snapshot.id })
      throw new Error('A draft changed. Inspect again for current diagnostics.')
    }
    return snapshot.id
  })
}

export async function inspectOpenIdeaDocument(
  server: Server,
  path: string,
  version: number,
  retain: () => Promise<number>
): Promise<OpenIdeaDocumentResult> {
  const providerBecameReady = /\.py[wi]?$/i.test(path) ? watchPythonStartup(server) : undefined
  const doc = await retain()
  let diagnostics: OpenIdeaDiagnostic[] = []
  let completed = false
  const channel = server.outputChannel<DiagnosticEvent>((event) => {
    if (event.type === 'file') {
      diagnostics = event.file.diagnostics
    } else if (event.type === 'done') {
      completed = event.summary.files === 1 && !event.summary.failed && !event.summary.cancelled
    }
  })
  try {
    const inspect = () =>
      server.invoke('inspect_code', {
        scope: { kind: 'files', paths: [path] },
        request: channel.id,
        onEvent: { $channel: channel.id }
      })
    await inspect()
    const readSnapshot = () =>
      server.invoke<{ version: number; text: string }>('doc_snapshot', { doc })
    let snapshot = await readSnapshot()
    if (snapshot.version === version && (await providerBecameReady?.())) {
      completed = false
      diagnostics = []
      await inspect()
      snapshot = await readSnapshot()
    }
    if (snapshot.version !== version) {
      return { kind: 'conflict', version: snapshot.version, text: snapshot.text }
    }
    if (!completed) {
      throw new Error('The IDE service did not inspect this document.')
    }
    return { kind: 'diagnostics', items: diagnostics }
  } catch (error) {
    void server.invoke('cancel_request', { id: channel.id }).catch(() => {})
    throw error
  } finally {
    channel.dispose()
    await server.invoke('doc_close', { doc }).catch(() => {})
  }
}
