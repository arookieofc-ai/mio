import type { QaAction, QaFeedback, QaRun, QaTicket } from '../../../shared/automations/qa-workflow'
import type { PipelineConfig } from '../../../shared/github/issue-flow/pipeline-config'
import {
  createPipelineRun,
  advancePipelineRun
} from '../../../shared/github/issue-flow/pipeline-run'
import { LocalWorkflowBus, type WorkflowEventBus, type WorkflowStore } from './workflow-events'

const qaPipeline: PipelineConfig = {
  version: 1,
  initial: 'testing',
  stages: [
    {
      id: 'testing',
      on: {
        'test.failed': { goto: 'blocked', markCurrent: 'attention' },
        'test.completed': { goto: null },
        'test.passed': { goto: 'ready' }
      }
    },
    { id: 'blocked', on: { 'test.requested': { goto: 'testing' } } },
    {
      id: 'ready',
      on: {
        'qa.submitting': { goto: 'submitting' },
        'test.completed': { goto: null },
        'test.invalidated': { goto: 'blocked', markCurrent: 'attention' }
      }
    },
    {
      id: 'submitting',
      on: {
        'qa.submitted': { goto: 'waiting' },
        'qa.uncertain': { goto: 'reconcile', markCurrent: 'attention' }
      }
    },
    {
      id: 'reconcile',
      on: { 'qa.submitted': { goto: 'waiting' }, 'test.requested': { goto: 'testing' } }
    },
    {
      id: 'waiting',
      on: {
        'qa.feedback': { goto: 'analyzing' },
        'test.completed': { goto: null },
        'qa.closed': { goto: null }
      }
    },
    { id: 'analyzing', on: { 'qa.summarized': { goto: 'decision' } } },
    {
      id: 'decision',
      on: {
        'qa.manual': { goto: null },
        'qa.deferred': { goto: null },
        'qa.feedback': { goto: 'analyzing' },
        'qa.returned': { goto: 'waiting' },
        'qa.accepted': { goto: null }
      }
    }
  ]
}

export type QaEffects = {
  test(run: QaRun): Promise<NonNullable<QaRun['test']>>
  verify(run: QaRun): Promise<void>
  ensureGitHubApp?(
    repository: Extract<NonNullable<QaRun['rule']['project']>, { provider: 'github' }>
  ): Promise<void>
  submit(run: QaRun): Promise<QaTicket | undefined>
  inspect(
    run: QaRun,
    number: number
  ): Promise<{ ticket: QaTicket; feedback: QaFeedback[]; closed: boolean }>
  summarize(feedback: QaFeedback[]): Promise<string>
  publishSummary?(run: QaRun, summary: string): Promise<void>
}

function message(error: unknown) {
  return (error instanceof Error ? error.message : String(error)).slice(0, 1000)
}

export class QaEngine {
  private draining?: Promise<void>
  private dirty = false
  private readonly unsubscribe: () => void

  constructor(
    readonly store: WorkflowStore,
    private readonly effects: QaEffects,
    private readonly bus: WorkflowEventBus = new LocalWorkflowBus()
  ) {
    this.unsubscribe = bus.subscribe('orca.qa', async (event) => {
      const run = store.get(event.runId)
      if (!run || event.revision !== run.revision) {
        return
      }
      const stage = run.pipeline.stages
      if (stage.testing === 'active') {
        await this.test(run)
      }
      if (stage.ready === 'active') {
        await this.submit(run)
      }
      if (stage.analyzing === 'active') {
        await this.analyze(run)
      }
    })
  }

  async close() {
    await this.draining
    this.unsubscribe()
    this.store.close()
  }

  drain(): Promise<void> {
    this.dirty = true
    return (this.draining ??= this.flush())
  }

  private async flush() {
    try {
      do {
        this.dirty = false
        if (await this.store.flush(this.bus)) {
          this.dirty = true
        }
      } while (this.dirty)
    } finally {
      this.draining = undefined
    }
  }

  start(input: Pick<QaRun, 'id' | 'automationId' | 'title' | 'workspaceId' | 'rule'>) {
    return this.store.save(
      { ...input, pipeline: createPipelineRun(qaPipeline, input.id), revision: 0, feedback: [] },
      'agent.completed'
    )
  }

  private move(run: QaRun, topic: string, patch: Partial<QaRun> = {}) {
    const pipeline = advancePipelineRun(qaPipeline, run.pipeline, { type: topic })
    if (pipeline === run.pipeline) {
      throw new Error('Action unavailable in this workflow stage.')
    }
    return this.store.save({ ...run, error: undefined, ...patch, pipeline }, topic)
  }

  private async test(run: QaRun) {
    let test: QaRun['test']
    try {
      test = await this.effects.test(run)
    } catch (error) {
      test = { passed: false, output: message(error) }
    }
    this.move(
      run,
      !test.passed ? 'test.failed' : run.rule.project ? 'test.passed' : 'test.completed',
      { test }
    )
  }

  private async submit(run: QaRun) {
    if (!run.rule.project) {
      this.move(run, 'test.completed')
      return
    }
    try {
      await this.effects.verify(run)
      if (run.rule.project?.provider === 'github' && this.effects.ensureGitHubApp) {
        await this.effects.ensureGitHubApp(run.rule.project)
      }
    } catch (error) {
      this.move(run, 'test.invalidated', { error: message(error) })
      return
    }
    // Claim before the external POST. A crash here requires reconciliation, never a blind repost.
    const claimed = this.move(run, 'qa.submitting')
    try {
      const ticket = await this.effects.submit(claimed)
      this.move(claimed, 'qa.submitted', { ticket })
    } catch (error) {
      this.move(claimed, 'qa.uncertain', { error: message(error) })
    }
  }

  private async analyze(run: QaRun) {
    const lines = run.feedback.flatMap((note) =>
      note.body
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
    )
    let summary = Array.from(new Set(lines))
      .map((line) => `• ${line}`)
      .join('\n')
    let error: string | undefined
    if (run.rule.ai) {
      try {
        const result = await this.effects.summarize(run.feedback)
        if (!result.trim()) {
          throw new Error('Empty summary')
        }
        summary = result
      } catch (caught) {
        error = message(caught)
      }
    }
    if (this.effects.publishSummary && summary.trim()) {
      try {
        await this.effects.publishSummary(run, summary)
      } catch (caught) {
        error ??= message(caught)
      }
    }
    this.move(run, 'qa.summarized', { summary, error })
  }

  async act(run: QaRun, action: QaAction) {
    switch (action.type) {
      case 'retry':
        return this.move(run, 'test.requested', { test: undefined })
      case 'decide':
        return this.move(run, `qa.${action.decision}`, { decision: action.decision })
      case 'attach': {
        if (run.pipeline.stages.reconcile !== 'active') {
          throw new Error('No pending submission')
        }
        const { ticket } = await this.effects.inspect(run, action.number)
        return this.move(run, 'qa.submitted', { ticket })
      }
      case 'read':
      case 'disable':
      case 'start':
        throw new Error('Invalid action')
    }
  }

  async sync(run: QaRun) {
    if (
      !run.ticket ||
      (run.pipeline.stages.waiting !== 'active' && run.pipeline.stages.decision !== 'active')
    ) {
      return
    }
    const { feedback, closed } = await this.effects.inspect(run, run.ticket.number)
    const fresh = feedback.filter(
      (note) => !run.feedback.some((old) => old.id === note.id && old.body === note.body)
    )
    if (fresh.length) {
      this.move(run, 'qa.feedback', {
        feedback: [
          ...run.feedback.filter((old) => !fresh.some((note) => note.id === old.id)),
          ...fresh
        ]
      })
    } else if (closed && run.pipeline.stages.waiting === 'active') {
      this.move(run, 'qa.closed', { decision: undefined })
    }
  }

  async acceptWebhookFeedback(feedback: {
    deliveryId: string
    runId: string
    author: string
    body: string
    url: string
  }) {
    const run = this.store.get(feedback.runId)
    if (!run || !run.ticket) {
      throw new Error('QA run is unavailable')
    }
    if (run.pipeline.stages.waiting !== 'active' && run.pipeline.stages.decision !== 'active') {
      return run
    }
    const id = `github:${feedback.deliveryId}`
    if (run.feedback.some((note) => note.id === id)) {
      return run
    }
    const next = this.move(run, 'qa.feedback', {
      feedback: [
        ...run.feedback,
        { id, author: feedback.author, body: feedback.body.slice(0, 8000), url: feedback.url }
      ]
    })
    await this.drain()
    return this.store.get(next.id) ?? next
  }

  async recover() {
    for (const run of this.store.localWaiting()) {
      this.move(run, 'test.completed')
    }
    for (const run of this.store.interrupted()) {
      if (run.rule.project) {
        this.move(run, 'qa.uncertain', { error: 'Interrupted during submission' })
      } else {
        const waiting = this.move(run, 'qa.submitted')
        this.move(waiting, 'test.completed')
      }
    }
    await this.drain()
  }
}
