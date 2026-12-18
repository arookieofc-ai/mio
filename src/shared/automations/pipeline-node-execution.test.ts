import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { assertPipelineTarget, AutomationPipelineSchema } from './automation-pipeline'
import {
  applyPipelineNodeExecutionPatch,
  formatPipelineWorkerStartFlags,
  mergePipelineNodeOverride,
  pipelineExecutionDefaultsFromBot,
  resolvePipelineNodeExecution,
  resolvePipelineNodes,
  validatePipelineExecution
} from './pipeline-node-execution'

describe('pipeline node agent/model/effort schema validation', () => {
  it('accepts valid per-node agent, model, and effort configurations and trims model/effort', () => {
    const parsed = AutomationPipelineSchema.parse({
      entry: 'plan',
      nodes: [
        {
          id: 'plan',
          prompt: 'Plan the change',
          agent: 'claude',
          model: '  opus  ',
          effort: ' high '
        },
        {
          id: 'code',
          prompt: 'Implement',
          agent: 'codex',
          model: 'gpt-5.6-sol',
          effort: 'ultra'
        },
        {
          id: 'verify',
          prompt: 'Verify with pi',
          agent: 'pi',
          model: 'anthropic/claude-sonnet-4-5',
          effort: 'high'
        },
        {
          id: 'summarize',
          prompt: 'Summarize',
          agent: 'opencode',
          model: 'anthropic/claude-sonnet-4-5'
        },
        {
          id: 'fallback',
          prompt: 'Use agent defaults',
          agent: 'aider'
        },
        {
          id: 'inherit-agent',
          prompt: 'Use bot agent with chosen model',
          model: 'opus',
          effort: 'medium'
        }
      ],
      edges: [
        { from: 'plan', to: 'code' },
        { from: 'code', to: 'verify' },
        { from: 'verify', to: 'summarize' },
        { from: 'summarize', to: 'fallback' },
        { from: 'fallback', to: 'inherit-agent' }
      ]
    })

    expect(parsed.nodes[0]).toMatchObject({ agent: 'claude', model: 'opus', effort: 'high' })
    expect(parsed.nodes[1]).toMatchObject({ agent: 'codex', model: 'gpt-5.6-sol', effort: 'ultra' })
    expect(parsed.nodes[4]).toMatchObject({ agent: 'aider' })
    expect(parsed.nodes[5]).toMatchObject({ model: 'opus', effort: 'medium' })
  })

  it('preserves full backward compatibility with existing pipeline JSONs omitting execution fields', () => {
    const example = JSON.parse(
      readFileSync(
        new URL('../../../examples/automations/github-bug.json', import.meta.url),
        'utf8'
      )
    )
    const parsed = AutomationPipelineSchema.parse(example)
    expect(parsed.nodes.length).toBeGreaterThan(0)
    expect(parsed.nodes.every((node) => node.agent === undefined && node.model === undefined)).toBe(
      true
    )
  })

  it('rejects unknown agents, invalid effort/model combos, unsupported agents, and malformed strings', () => {
    const parseNode = (node: Record<string, unknown>) =>
      AutomationPipelineSchema.safeParse({
        nodes: [{ id: 'step', prompt: 'Do work', ...node }]
      })

    expect(parseNode({ agent: 'nonexistent-agent' }).success).toBe(false)
    expect(parseNode({ agent: 'claude', effort: 'high' }).success).toBe(false)
    expect(parseNode({ effort: 'high' }).success).toBe(false)
    expect(parseNode({ agent: 'claude', model: 'haiku', effort: 'high' }).success).toBe(false)
    expect(parseNode({ agent: 'codex', model: 'gpt-5.5', effort: 'ultra' }).success).toBe(false)
    expect(
      parseNode({ agent: 'opencode', model: 'anthropic/claude', effort: 'not-a-valid-effort' })
        .success
    ).toBe(false)
    expect(parseNode({ agent: 'aider', model: 'gpt-4o' }).success).toBe(false)
    expect(parseNode({ agent: 'pi', model: 'claude-sonnet-4-5' }).success).toBe(false)
    expect(parseNode({ model: 'opus', effort: 'definitely-invalid-effort' }).success).toBe(false)
    expect(parseNode({ agent: 'claude', model: '   ' }).success).toBe(false)
    expect(parseNode({ agent: 'claude', model: 'opus\nbad' }).success).toBe(false)
    expect(parseNode({ agent: 'claude', model: 'a'.repeat(257) }).success).toBe(false)
  })

  it('rejects agent, model, and effort on automatic testGate and githubGate.automatic nodes', () => {
    for (const patch of [
      { agent: 'claude' },
      { model: 'opus' },
      { agent: 'claude', model: 'opus', effort: 'high' }
    ]) {
      const testGateResult = AutomationPipelineSchema.safeParse({
        entry: 'test',
        nodes: [
          {
            id: 'test',
            prompt: 'Run tests',
            ...patch,
            testGate: { command: 'pnpm test', passed: 'ok', failed: 'fix' }
          },
          { id: 'ok', prompt: 'Done' },
          { id: 'fix', prompt: 'Fix' }
        ],
        edges: [
          { from: 'test', to: 'ok' },
          { from: 'test', to: 'fix' }
        ]
      })
      expect(testGateResult.success).toBe(false)

      const autoGithubResult = AutomationPipelineSchema.safeParse({
        entry: 'ci',
        nodes: [
          {
            id: 'ci',
            prompt: 'Check CI',
            ...patch,
            githubGate: {
              kind: 'checks',
              automatic: true,
              base: 'main',
              required: ['CI'],
              passed: 'ok',
              failed: 'fix'
            }
          },
          { id: 'ok', prompt: 'Done' },
          { id: 'fix', prompt: 'Fix' }
        ],
        edges: [
          { from: 'ci', to: 'ok' },
          { from: 'ci', to: 'fix' }
        ]
      })
      expect(autoGithubResult.success).toBe(false)
    }

    // Manual (non-automatic) githubGate starts a worker and accepts agent/model/effort.
    const manualGithubResult = AutomationPipelineSchema.safeParse({
      entry: 'ci',
      nodes: [
        {
          id: 'ci',
          prompt: 'Check CI manually',
          agent: 'claude',
          model: 'opus',
          effort: 'high',
          githubGate: {
            kind: 'checks',
            base: 'main',
            required: ['CI'],
            passed: 'ok',
            failed: 'fix'
          }
        },
        { id: 'ok', prompt: 'Done' },
        { id: 'fix', prompt: 'Fix' }
      ],
      edges: [
        { from: 'ci', to: 'ok' },
        { from: 'ci', to: 'fix' }
      ]
    })
    expect(manualGithubResult.success).toBe(true)
  })

  it('validates omitted node agent against the automation default agent in assertPipelineTarget', () => {
    const pipeline = AutomationPipelineSchema.parse({
      nodes: [{ id: 'review', prompt: 'Review', model: 'haiku', effort: 'high' }]
    })
    expect(() =>
      assertPipelineTarget({
        agentId: 'claude',
        bot: { botId: 'bot-1', runsIn: 'new', resultsTo: 'none' },
        pipeline
      })
    ).toThrow(/haiku does not support effort high/)

    expect(() =>
      assertPipelineTarget({
        agentId: 'aider',
        bot: { botId: 'bot-1', runsIn: 'new', resultsTo: 'none' },
        pipeline: { nodes: [{ id: 'review', prompt: 'Review', model: 'opus' }] }
      })
    ).toThrow(/does not support launch-time model selection/)
  })
})

describe('pipeline node execution precedence and dynamic override merging', () => {
  it('enforces runtime override > node schema > automation/bot default with safe agent/model resets', () => {
    const defaults = { agent: 'codex' as const, model: 'gpt-5.6-sol', effort: 'high' }
    const node = {
      id: 'review',
      prompt: 'Review',
      agent: 'claude' as const,
      model: 'opus',
      effort: 'max'
    }

    // Inherit bot defaults when node omits execution fields.
    expect(resolvePipelineNodeExecution(defaults, {})).toEqual({
      agent: 'codex',
      model: 'gpt-5.6-sol',
      effort: 'high'
    })

    // Switching agent on node drops bot's model and effort.
    expect(resolvePipelineNodeExecution(defaults, { agent: 'claude' })).toEqual({
      agent: 'claude'
    })

    // Switching model on node drops bot's effort.
    expect(resolvePipelineNodeExecution(defaults, { model: 'gpt-5.5' })).toEqual({
      agent: 'codex',
      model: 'gpt-5.5'
    })

    // Runtime override beats node schema.
    expect(
      resolvePipelineNodeExecution(defaults, node, {
        agent: 'codex',
        model: 'gpt-5.5',
        effort: 'medium'
      })
    ).toEqual({ agent: 'codex', model: 'gpt-5.5', effort: 'medium' })

    // Runtime override changing only effort keeps node's agent and model.
    expect(resolvePipelineNodeExecution(defaults, node, { effort: 'low' })).toEqual({
      agent: 'claude',
      model: 'opus',
      effort: 'low'
    })

    // Runtime override changing only model drops node's effort.
    expect(resolvePipelineNodeExecution(defaults, node, { model: 'haiku' })).toEqual({
      agent: 'claude',
      model: 'haiku'
    })

    // Runtime override clearing model also clears effort.
    expect(resolvePipelineNodeExecution(defaults, node, { model: null })).toEqual({
      agent: 'claude'
    })

    // Runtime override clearing effort keeps model.
    expect(resolvePipelineNodeExecution(defaults, node, { effort: null })).toEqual({
      agent: 'claude',
      model: 'opus'
    })

    // Runtime override clearing agent reverts to automation/bot default.
    expect(resolvePipelineNodeExecution(defaults, node, { agent: null })).toEqual({
      agent: 'codex',
      model: 'gpt-5.6-sol',
      effort: 'high'
    })
  })

  it('merges sequential mid-run override patches and applies definition patches cleanly', () => {
    const first = mergePipelineNodeOverride(undefined, {
      agent: 'claude',
      model: 'opus',
      effort: 'high'
    })
    expect(mergePipelineNodeOverride(first, { effort: 'medium' })).toEqual({
      agent: 'claude',
      model: 'opus',
      effort: 'medium'
    })
    expect(mergePipelineNodeOverride(first, { agent: 'codex' })).toEqual({
      agent: 'codex'
    })
    expect(mergePipelineNodeOverride(first, { model: null })).toEqual({
      agent: 'claude',
      model: null,
      effort: null
    })

    const patched = applyPipelineNodeExecutionPatch(
      { id: 'review', prompt: 'Review', agent: 'claude', model: 'opus', effort: 'max' },
      { model: 'sonnet' }
    )
    expect(patched).toEqual({ id: 'review', prompt: 'Review', agent: 'claude', model: 'sonnet' })

    const cleared = applyPipelineNodeExecutionPatch(patched, null)
    expect(cleared).toEqual({ id: 'review', prompt: 'Review' })
  })

  it('omits --effort in worker-start flags when model is unset and resolves graph nodes', () => {
    expect(formatPipelineWorkerStartFlags({ agent: 'claude' })).toEqual(['--agent', 'claude'])
    expect(formatPipelineWorkerStartFlags({ agent: 'claude', model: 'opus' })).toEqual([
      '--agent',
      'claude',
      '--model',
      'opus'
    ])
    expect(
      formatPipelineWorkerStartFlags({ agent: 'claude', model: 'opus', effort: 'high' })
    ).toEqual(['--agent', 'claude', '--model', 'opus', '--effort', 'high'])
    expect(formatPipelineWorkerStartFlags({ agent: 'claude', effort: 'high' })).toEqual([
      '--agent',
      'claude'
    ])

    expect(
      pipelineExecutionDefaultsFromBot({
        agent: 'claude',
        launch: { options: { effort: 'high' } }
      })
    ).toEqual({ agent: 'claude' })

    expect(
      resolvePipelineNodes({
        defaults: { agent: 'codex' },
        nodes: [{ id: 'code' }, { id: 'review', agent: 'claude', model: 'opus', effort: 'high' }],
        overrides: { code: { model: 'gpt-5.5', effort: 'medium' } }
      })
    ).toEqual({
      code: { agent: 'codex', model: 'gpt-5.5', effort: 'medium' },
      review: { agent: 'claude', model: 'opus', effort: 'high' }
    })

    expect(() =>
      validatePipelineExecution(
        [{ id: 'code' }],
        { agent: 'codex' },
        { missing: { agent: 'claude' } }
      )
    ).toThrow(/Unknown workflow node "missing"/)
  })
})
