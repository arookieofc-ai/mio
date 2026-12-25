import { randomUUID } from 'node:crypto'
import { taskProblemPage, taskProblemSource } from './openidea-project-run'
import { problemSource } from './openidea-task-problems'
import type { OpenIdeaDiagnostic } from '../../../shared/rpc-contract/editor/openidea-document'
import {
  PROBLEMS_PAGE_SIZE,
  type InspectionSummary,
  type ProblemsOperation,
  type ProblemsPage,
  type ProblemsResult,
  type WorkspaceProblem
} from '../../../shared/rpc-contract/editor/openidea-problems'
import { relativePathInsideRoot } from '../../../shared/file-access/cross-platform-path'
import { acquireOpenIdeaProject } from './openidea-project'
import { openIdeaProjectKey, type OpenIdeaProjectOwner } from './openidea-project-owner'
import { openIdeaErrorDetails } from './openidea-server'

type InspectionEvent =
  | { type: 'started'; total: number }
  | { type: 'file'; done: number; file: { path: string; diagnostics: OpenIdeaDiagnostic[] } }
  | { type: 'done'; summary: InspectionSummary }
const inspections = new Map<string, ProjectInspection>()
const MAX_PROBLEMS = 5000
const RETENTION_MS = 15 * 60_000

class ProjectInspection {
  readonly handle = randomUUID()
  state: ProblemsPage['state'] = 'running'
  private readonly items: WorkspaceProblem[] = []
  private done = 0
  private total = 0
  private problems = 0
  private summary: InspectionSummary | null = null
  private error = ''
  retention?: NodeJS.Timeout
  private cancelRequest?: () => Promise<unknown>

  constructor(private readonly owner: OpenIdeaProjectOwner) {}

  get active() {
    return this.state === 'running' || this.state === 'cancelling'
  }

  page(offset: number, severity?: WorkspaceProblem['severity']): ProblemsPage {
    const matching = severity ? this.items.filter((item) => item.severity === severity) : this.items
    return {
      handle: this.handle,
      state: this.state,
      done: this.done,
      total: this.total,
      restrictedRoot: this.state === 'restricted' ? this.owner.root : null,
      summary: this.summary,
      problems: this.problems,
      error: this.error,
      stored: this.items.length,
      matching: matching.length,
      items: matching.slice(offset, offset + PROBLEMS_PAGE_SIZE)
    }
  }

  async source(index: number) {
    return problemSource(this.owner.root, this.items[index])
  }

  async cancel() {
    if (this.state !== 'running') {
      return
    }
    this.state = 'cancelling'
    try {
      await this.cancelRequest?.()
    } catch (error) {
      if (this.active) {
        this.state = 'running'
      }
      throw error
    }
  }

  private receive(event: InspectionEvent) {
    if (event.type === 'started') {
      this.total = event.total
    } else if (event.type === 'done') {
      this.summary = event.summary
      this.problems = event.summary.problems
    } else {
      this.done = Math.max(this.done, event.done)
      this.problems += event.file.diagnostics.length
      const relativePath = relativePathInsideRoot(this.owner.root, event.file.path)
      if (!relativePath) {
        return
      }
      for (const diagnostic of event.file.diagnostics) {
        if (this.items.length >= MAX_PROBLEMS) {
          break
        }
        const { line, col } = diagnostic.range.start
        this.items.push({
          relativePath,
          index: this.items.length,
          line: line + 1,
          column: col + 1,
          severity: diagnostic.severity,
          message: diagnostic.message.slice(0, 2048),
          source: diagnostic.source?.slice(0, 128) ?? null,
          code: diagnostic.code?.slice(0, 128) ?? null
        })
      }
    }
  }

  private cancelledBeforeScan() {
    if (this.state !== 'cancelling') {
      return false
    }
    this.state = 'cancelled'
    return true
  }

  async inspect(
    binary: string,
    drafts: { handle: string; version: number }[],
    prepared: () => void
  ) {
    try {
      const held = await acquireOpenIdeaProject(binary, this.owner)
      const docs: number[] = []
      try {
        const trust = await held.server.invoke<{ trusted: boolean }>('project_trust_status', {
          path: this.owner.root
        })
        if (this.cancelledBeforeScan()) {
          return
        }
        if (!trust.trusted) {
          this.state = 'restricted'
          return
        }
        for (const draft of drafts) {
          if (this.cancelledBeforeScan()) {
            return
          }
          docs.push(
            await held.project.documents.retainInspectionDraft(held.server, {
              workspace: this.owner.worktreeId,
              handle: draft.handle,
              version: draft.version
            })
          )
        }
        prepared()
        if (this.cancelledBeforeScan()) {
          return
        }
        const channel = held.server.outputChannel<InspectionEvent>((event) => this.receive(event))
        this.cancelRequest = () => held.server.invoke('cancel_request', { id: channel.id }, null)
        try {
          await held.server.invoke(
            'inspect_code',
            { scope: { kind: 'project' }, request: channel.id, onEvent: { $channel: channel.id } },
            null
          )
          if (!this.summary) {
            throw new Error('The language service returned no inspection summary.')
          }
          this.state = this.summary.cancelled ? 'cancelled' : 'finished'
        } finally {
          channel.dispose()
          this.cancelRequest = undefined
        }
      } finally {
        await Promise.allSettled(docs.map((doc) => held.server.invoke('doc_close', { doc })))
        held.release()
      }
    } catch (error) {
      const details = openIdeaErrorDetails(error)
      if (details?.kind === 'cancelled') {
        this.state = 'cancelled'
      } else {
        this.state = 'error'
        this.error = details?.message ?? (error instanceof Error ? error.message : String(error))
      }
    }
  }
}

export async function inspectProjectProblems(
  binary: string,
  owner: OpenIdeaProjectOwner,
  op: ProblemsOperation
): Promise<ProblemsResult> {
  if (op.kind === 'taskSource') {
    return { kind: 'source', location: await taskProblemSource(owner, op.handle, op.index) }
  }
  const key = openIdeaProjectKey(owner)
  let scan = inspections.get(key)
  if (op.kind === 'start' && !scan?.active && (scan?.handle ?? null) === op.previous) {
    clearTimeout(scan?.retention)
    const prepared = Promise.withResolvers<void>()
    const next = new ProjectInspection(owner)
    inspections.set(key, next)
    scan = next
    void next.inspect(binary, op.drafts ?? [], prepared.resolve).finally(() => {
      prepared.resolve()
      if (inspections.get(key) !== next) {
        return
      }
      const handle = next.handle
      next.retention = setTimeout(() => {
        if (inspections.get(key)?.handle === handle) {
          inspections.delete(key)
        }
      }, RETENTION_MS).unref()
    })
    if (op.drafts?.length) {
      await prepared.promise
    }
  }
  if (op.kind === 'source' || op.kind === 'cancel') {
    if (!scan || scan.handle !== op.handle) {
      throw new Error('The inspection has changed. Reopen workspace problems.')
    }
    if (op.kind === 'source') {
      return { kind: 'source', location: await scan.source(op.index) }
    }
    await scan.cancel()
  }
  return {
    kind: 'page',
    ...(op.kind === 'read' && op.tasks ? { tasks: taskProblemPage(owner, op.tasks) } : {}),
    page:
      scan?.page(
        op.kind === 'read' ? op.offset : 0,
        op.kind === 'read' ? op.severity : undefined
      ) ?? null
  }
}
