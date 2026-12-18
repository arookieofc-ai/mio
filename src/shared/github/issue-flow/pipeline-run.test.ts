import { describe, expect, it } from 'vitest'
import {
  createGithubIssuePipelineTask,
  createLinearTicketPipelineTask,
  createPromptPipelineTask,
  derivePipelineTaskTriageEvent
} from '../../pipeline/pipeline-task'
import {
  DEFAULT_PIPELINE_CONFIG,
  parsePipelineConfigText,
  validatePipelineConfig,
  type PipelineConfig
} from './pipeline-config'
import { advancePipelineRun, createPipelineRun, resumeBlockedPipelineRun } from './pipeline-run'
import { findProtectedPathViolations } from './protected-paths'

const CUSTOM: PipelineConfig = {
  version: 1,
  initial: 'triage',
  stages: [
    { id: 'triage', on: { 'triaged:auto': { goto: 'merge' } } },
    { id: 'merge', on: { merged: { goto: null } } }
  ]
}

describe('pipeline-run', () => {
  it('starts at the configured initial stage', () => {
    expect(createPipelineRun(CUSTOM, 'task-1')).toEqual({
      taskId: 'task-1',
      stages: { triage: 'active', merge: 'idle' },
      completed: false
    })
  })

  it('runs a custom two-stage pipeline to completion', () => {
    let run = createPipelineRun(CUSTOM, 'task-1')
    run = advancePipelineRun(CUSTOM, run, { type: 'triaged:auto' })
    expect(run.stages).toEqual({ triage: 'pass', merge: 'active' })
    run = advancePipelineRun(CUSTOM, run, { type: 'merged' })
    expect(run).toEqual({
      taskId: 'task-1',
      stages: { triage: 'pass', merge: 'pass' },
      completed: true,
      reworkRounds: 0,
      blockedReason: null
    })
  })

  it('ignores unknown events and freezes completed runs', () => {
    let run = createPipelineRun(CUSTOM, 'issue-1')
    expect(advancePipelineRun(CUSTOM, run, { type: 'merged' })).toBe(run)
    run = advancePipelineRun(CUSTOM, run, { type: 'triaged:auto' })
    run = advancePipelineRun(CUSTOM, run, { type: 'merged' })
    expect(advancePipelineRun(CUSTOM, run, { type: 'triaged:auto' })).toBe(run)
  })

  it('runs the default seven stages through verify, review and CI rework loops', () => {
    const config = { ...DEFAULT_PIPELINE_CONFIG, maxReworkRounds: 5 }
    let run = createPipelineRun(config, 'issue-9')
    run = advancePipelineRun(config, run, { type: 'triaged:manual' })
    expect(run.stages).toMatchObject({ triage: 'pass', approval: 'active' })
    run = advancePipelineRun(config, run, { type: 'approved', actor: 'human' })
    run = advancePipelineRun(config, run, { type: 'fix:completed' })
    run = advancePipelineRun(config, run, { type: 'verify:failed' })
    expect(run.stages).toMatchObject({ verify: 'attention', fix: 'active' })
    run = advancePipelineRun(config, run, { type: 'fix:completed' })
    run = advancePipelineRun(config, run, { type: 'verify:passed' })
    run = advancePipelineRun(config, run, { type: 'review:changes-requested' })
    expect(run.stages).toMatchObject({ review: 'attention', fix: 'active' })
    run = advancePipelineRun(config, run, { type: 'fix:completed' })
    run = advancePipelineRun(config, run, { type: 'verify:passed' })
    run = advancePipelineRun(config, run, { type: 'review:passed' })
    run = advancePipelineRun(config, run, { type: 'ci:failed' })
    expect(run.stages).toMatchObject({ ci: 'attention', fix: 'active' })
    expect(run.reworkRounds).toBe(3)
    run = advancePipelineRun(config, run, { type: 'fix:completed' })
    run = advancePipelineRun(config, run, { type: 'verify:passed' })
    run = advancePipelineRun(config, run, { type: 'review:passed' })
    run = advancePipelineRun(config, run, { type: 'ci:passed' })
    run = advancePipelineRun(config, run, { type: 'merged', actor: 'human' })
    expect(run.completed).toBe(true)
    expect(run.stages.merge).toBe('pass')
  })

  it('stops a runaway rework loop at maxReworkRounds until a human resumes it', () => {
    const config = { ...DEFAULT_PIPELINE_CONFIG, maxReworkRounds: 2 }
    let run = advancePipelineRun(config, createPipelineRun(config, 'issue-3'), {
      type: 'triaged:auto'
    })
    for (let round = 0; round < 2; round += 1) {
      run = advancePipelineRun(config, run, { type: 'fix:completed' })
      run = advancePipelineRun(config, run, { type: 'verify:failed' })
    }
    run = advancePipelineRun(config, run, { type: 'fix:completed' })
    run = advancePipelineRun(config, run, { type: 'verify:failed' })
    expect(run.stages).toMatchObject({ verify: 'attention', fix: 'pass' })
    expect(run.blockedReason).toBe('rework_limit_reached')

    const resumed = resumeBlockedPipelineRun(config, run, 'fix')
    expect(resumed).toMatchObject({ reworkRounds: 0, blockedReason: null })
    expect(resumed.stages.fix).toBe('active')
  })

  it('never lets an agent pass the approval or merge stages', () => {
    const config = DEFAULT_PIPELINE_CONFIG
    const waiting = advancePipelineRun(config, createPipelineRun(config, 'issue-4'), {
      type: 'triaged:manual'
    })
    const blocked = advancePipelineRun(config, waiting, { type: 'approved', actor: 'agent' })
    expect(blocked.stages).toMatchObject({ approval: 'attention', fix: 'idle' })
    expect(blocked.blockedReason).toBe('human_approval_required')
    const approved = advancePipelineRun(
      config,
      resumeBlockedPipelineRun(config, blocked, 'approval'),
      { type: 'approved', actor: 'human' }
    )
    expect(approved.stages.fix).toBe('active')
  })

  it('flags protected files across path separators', () => {
    expect(
      findProtectedPathViolations([
        'src/app.ts',
        '.orca\\pipeline.json',
        './.claude/hooks/on-stop.sh',
        '.claude/settings.local.json',
        'docs\\REVIEW.md'
      ])
    ).toEqual([
      '.orca/pipeline.json',
      '.claude/hooks/on-stop.sh',
      '.claude/settings.local.json',
      'docs/REVIEW.md'
    ])
  })

  it('rejects configs with unknown targets and bad versions', () => {
    expect(
      validatePipelineConfig({ version: 2, initial: 'a', stages: [{ id: 'a', on: {} }] })
    ).toEqual(['pipeline config version must be 1'])
    expect(
      validatePipelineConfig({
        version: 1,
        initial: 'a',
        stages: [{ id: 'a', on: { go: { goto: 'missing' } } }]
      })
    ).toEqual(['stage a event go points at unknown stage missing'])
    expect(() => parsePipelineConfigText('{"version":1,"initial":"a","stages":[]}')).toThrow(
      'at least one stage'
    )
  })

  it('creates runs and derives triage events across prompt, github issue, and linear sources', () => {
    const promptTask = createPromptPipelineTask('Fix flaky worktree cleanup\nExtra details', {
      id: 'prompt-1',
      createdAt: 100
    })
    expect(promptTask.title).toBe('Fix flaky worktree cleanup')
    expect(derivePipelineTaskTriageEvent(promptTask)).toBe('triaged:auto')
    expect(derivePipelineTaskTriageEvent(promptTask, { requireApproval: true })).toBe(
      'triaged:manual'
    )

    const issueTask = createGithubIssuePipelineTask(
      'acme/mio',
      {
        number: 42,
        title: 'Add linear sync',
        state: 'open',
        url: 'https://github.com/acme/mio/issues/42',
        labels: ['feature']
      },
      { createdAt: 200 }
    )
    expect(derivePipelineTaskTriageEvent(issueTask)).toBe('triaged:manual')

    const linearTask = createLinearTicketPipelineTask(
      { identifier: 'ORC-12', title: 'Fix crash on startup' },
      { createdAt: 300 }
    )
    const run = advancePipelineRun(
      DEFAULT_PIPELINE_CONFIG,
      createPipelineRun(DEFAULT_PIPELINE_CONFIG, linearTask),
      { type: derivePipelineTaskTriageEvent(linearTask) }
    )
    expect(run.taskId).toBe('linear:ORC-12')
    expect(run.stages).toMatchObject({ triage: 'pass', fix: 'active' })
  })
})
