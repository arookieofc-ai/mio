import { OpenIdeaEditHistoryLeases } from './openidea-edit-history-leases'
import { OpenIdeaCompletionList } from './openidea-completion-list'
import { queryHierarchy } from './openidea-hierarchy'
import { queryOpenIdeaDocument, type OpenIdeaDocumentSnapshot } from './openidea-document-queries'
import { OpenIdeaWorkspaceEdit } from './openidea-workspace-edit'
import { runDocumentEditOperation } from './openidea-document-edit-operations'
import { runChangeSignature, type SignatureRefactoringLease } from './openidea-change-signature'
import { pinInspectionDraft, type InspectionDraftTarget } from './openidea-file-diagnostics'
import { OpenIdeaQuickFixes } from './openidea-quick-fixes'
import {
  isPinnedDocumentQuery,
  runPinnedDocumentQuery,
  type PinnedDocumentQuery
} from './openidea-pinned-document-query'
import { prepareStructuralReplace } from './openidea-structural-replace'
import { prepareWorkspaceReplace } from './openidea-workspace-replace'
import { randomUUID } from 'node:crypto'
import { runKeyedSerializedOperation } from '../../../shared/concurrency/keyed-serialized-operations'
import type { OpenIdeaRange } from '../../../shared/rpc-contract/editor/openidea-params'
import type {
  OpenIdeaDocumentOperation,
  OpenIdeaDocumentResult
} from '../../../shared/rpc-contract/editor/openidea-document'
import type { startOpenIdeaServer } from './openidea-server'

type Server = ReturnType<typeof startOpenIdeaServer>
type Lease = SignatureRefactoringLease & {
  doc: number
  path: string
  workspace: string
  lastUsed: number
  pinned?: boolean
  fixes?: OpenIdeaQuickFixes
  completions?: OpenIdeaCompletionList
}
const LEASE_TTL_MS = 180_000

export class OpenIdeaDocuments {
  private readonly leases = new Map<string, Lease>()
  private readonly queues = new Map<string, Promise<void>>()
  readonly editHistory = new OpenIdeaEditHistoryLeases()
  private nextRequest = 1

  private nextSweep = 0

  constructor(private readonly root: string) {}

  get protectedUntil() {
    let until = this.editHistory.expiresAt
    for (const lease of this.leases.values()) {
      if (lease.edit?.phase === 'preview' || lease.changeSignature || lease.pinned) {
        until = Math.max(until, lease.lastUsed + LEASE_TTL_MS)
      }
    }
    return until
  }

  async run(
    server: Server,
    path: string,
    op: OpenIdeaDocumentOperation,
    workspace = this.root
  ): Promise<OpenIdeaDocumentResult> {
    const now = Date.now()
    if (now >= this.nextSweep) {
      this.nextSweep = now + 60_000
      const pinned = this.editHistory.pinned(now)
      await Promise.all(
        Array.from(this.leases)
          .filter(([handle, lease]) => !pinned.has(handle) && now - lease.lastUsed >= LEASE_TTL_MS)
          .map(([handle, lease]) => {
            return runKeyedSerializedOperation(this.queues, lease.path, async () => {
              if (
                this.leases.has(handle) &&
                now - lease.lastUsed >= LEASE_TTL_MS &&
                !this.editHistory.isPinned(handle, now)
              ) {
                this.leases.delete(handle)
                await server.invoke('doc_close', { doc: lease.doc })
              }
            })
          })
      )
    }
    // A close only consumes the caller's handle, even after the file has moved.
    const key = op.kind === 'close' ? this.leases.get(op.handle)?.path : path
    if (!key) {
      return { kind: 'expired' }
    }
    if (isPinnedDocumentQuery(op)) {
      const target = { ...op, workspace, path: key }
      const firstRequest = this.nextRequest
      this.nextRequest += op.kind === 'referenceCounts' ? op.positions.length : 0
      return runPinnedDocumentQuery(server, key, this.root, op, firstRequest, () =>
        this.retainInspectionDraft(server, target)
      )
    }
    return runKeyedSerializedOperation(this.queues, key, () =>
      this.execute(server, key, op, workspace)
    )
  }

  retainInspectionDraft(server: Server, target: InspectionDraftTarget) {
    return pinInspectionDraft(server, this.queues, this.leases, target)
  }

  private async execute(
    server: Server,
    path: string,
    op: Exclude<OpenIdeaDocumentOperation, PinnedDocumentQuery>,
    workspace: string
  ): Promise<OpenIdeaDocumentResult> {
    if (op.kind === 'inspectCalls' || op.kind === 'inspectTypes') {
      const opened = await server.invoke<OpenIdeaDocumentSnapshot>('doc_open', { path })
      try {
        if (opened.large || opened.text.length > 1_000_000) {
          throw new Error('Document exceeds the IDE text limit')
        }
        return await queryHierarchy(server, opened.id, op, this.nextRequest++)
      } finally {
        await server.invoke('doc_close', { doc: opened.id })
      }
    }
    if (op.kind === 'open' || op.kind === 'openDisk') {
      const snapshot = await server.invoke<OpenIdeaDocumentSnapshot>('doc_open', { path })
      const occupied = [...this.leases.values()].some((lease) => lease.doc === snapshot.id)
      if (snapshot.large || snapshot.text.length > 1_000_000) {
        await server.invoke('doc_close', { doc: snapshot.id })
        throw new Error('Document exceeds the IDE text limit')
      }
      const text = op.kind === 'open' ? op.text : snapshot.text
      if (text !== snapshot.text && (occupied || snapshot.readOnly)) {
        await server.invoke('doc_close', { doc: snapshot.id })
        return { kind: 'conflict', version: snapshot.version, text: snapshot.text }
      }
      try {
        let version = snapshot.version
        if (text !== snapshot.text) {
          version = await server.invoke<number>('doc_edit', {
            doc: snapshot.id,
            baseVersion: version,
            changes: { changes: [{ from: 0, to: snapshot.text.length, insert: text }] }
          })
        }
        const handle = randomUUID()
        this.leases.set(handle, { path, workspace, doc: snapshot.id, lastUsed: Date.now() })
        return { kind: 'opened', handle, version }
      } catch (error) {
        await server.invoke('doc_close', { doc: snapshot.id }).catch(() => {})
        throw error
      }
    }
    const lease = this.leases.get(op.handle)
    if (!lease || lease.path !== path || lease.workspace !== workspace) {
      return { kind: 'expired' }
    }
    lease.lastUsed = Date.now()
    if (op.kind === 'renew') {
      lease.pinned = Boolean(op.drafts?.length)
      for (const handle of op.drafts ?? []) {
        const pin = this.leases.get(handle)
        if (pin?.workspace === workspace) {
          pin.lastUsed = lease.lastUsed
        }
      }
      return { kind: 'renewed' }
    }
    const doc = lease.doc
    if (op.kind === 'close') {
      this.editHistory.release(op.handle)
      this.leases.delete(op.handle)
      await server.invoke('doc_close', { doc })
      return { kind: 'closed' }
    }
    if ('ticket' in op) {
      return runDocumentEditOperation(
        { server, queues: this.queues, leases: this.leases, history: this.editHistory },
        lease,
        op
      )
    }
    const snapshot = await server.invoke<OpenIdeaDocumentSnapshot>('doc_snapshot', { doc })
    if (snapshot.large || snapshot.text.length > 1_000_000) {
      throw new Error('Document exceeds the IDE text limit')
    }
    if (op.version !== snapshot.version) {
      return { kind: 'conflict', version: snapshot.version, text: snapshot.text }
    }
    switch (op.kind) {
      case 'complete': {
        const request = this.nextRequest++
        const list = await OpenIdeaCompletionList.open(server, doc, op, request, this.root)
        lease.completions = typeof list === 'string' ? undefined : list
        return typeof list === 'string'
          ? { kind: 'completion', items: [], unavailable: list }
          : list.describe()
      }
      case 'resolveCompletion': {
        const item = await lease.completions?.resolve(server, doc, op)
        return { kind: 'resolvedCompletion', item: item ?? null }
      }
      case 'edit': {
        let lastEnd = 0
        let length = snapshot.text.length
        for (const change of op.changes) {
          if (
            change.from < lastEnd ||
            change.from > change.to ||
            change.to > snapshot.text.length
          ) {
            throw new Error('Invalid IDE edit range')
          }
          length += change.insert.length - (change.to - change.from)
          lastEnd = change.to
        }
        if (length > 1_000_000) {
          throw new Error('Document exceeds the IDE text limit')
        }
        const version = await server.invoke<number>('doc_edit', {
          doc,
          baseVersion: op.version,
          changes: { changes: op.changes }
        })
        lease.completions = undefined
        return { kind: 'updated', version }
      }
      case 'quickFixes':
        lease.fixes = new OpenIdeaQuickFixes(op.version, op.scope)
        return { kind: 'quickFixes', actions: await lease.fixes.list(server, doc, op.range) }
      case 'previewQuickFix': {
        if (!lease.fixes) {
          throw new Error('The list of fixes has expired.')
        }
        const { edit, hasCommand } = await lease.fixes.preview(
          server,
          this.root,
          doc,
          op.version,
          op.action,
          op.resourcePreview
        )
        lease.edit = edit
        return { ...edit.describe(), kind: 'workspaceEditPreview', hasCommand }
      }
      case 'prepareChangeSignature':
      case 'previewChangeSignature':
        return runChangeSignature(server, this.root, lease, doc, op, this.nextRequest++)
      case 'prepareRename':
        return {
          kind: 'renameRange',
          range: await server.invoke<OpenIdeaRange | null>('lsp_prepare_rename', {
            doc,
            pos: op.pos
          })
        }
      case 'previewRename': {
        lease.edit = undefined
        lease.edit = await OpenIdeaWorkspaceEdit.rename(
          server,
          this.root,
          doc,
          op.pos,
          op.newName,
          this.nextRequest++,
          op.resourcePreview
        )
        return lease.edit.describe()
      }
      case 'previewReplace':
      case 'previewStructuralReplace': {
        lease.edit = undefined
        const result =
          op.kind === 'previewReplace'
            ? await prepareWorkspaceReplace(server, this.root, op.request)
            : await prepareStructuralReplace(server, this.root, op.request)
        lease.edit = result?.edit
        return result?.reply ?? { kind: 'replaceNeedsTrust' }
      }
      case 'callHierarchy':
      case 'typeHierarchy':
      case 'inlayHints':
      case 'outline':
      case 'navigate':
      case 'hover':
      case 'signature':
      case 'format':
      case 'organizeImports':
        return queryOpenIdeaDocument(server, doc, path, op, this.nextRequest++)
    }
  }
}
