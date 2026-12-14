import * as z from 'zod'
import type { BugfixRegression } from './bugfix-regression'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import type { TuiAgent } from '../agent-launch/catalog/tui-agent'
import { isTuiAgent } from '../agent-launch/catalog/tui-agent-config'
import { harnessPolicySchema } from '../harness/harness-policy-schema'
import type { HarnessPolicy } from '../harness/harness-policy'
import type { Automation } from './automation-definition'
import {
  GitHubWorkflowGateSchema,
  type GitHubWorkflowEvidence,
  type GitHubWorkflowGate,
  type GitHubWorkflowIssue
} from './github-workflow-gate'
import {
  PIPELINE_NODE_ID_PATTERN,
  PipelineNodeAgentSchema,
  PipelineNodeEffortSchema,
  PipelineNodeModelSchema,
  pipelineNodeConfigIssue,
  validatePipelineExecution,
  type PipelineExecutionDefaults,
  type PipelineNodeExecution,
  type PipelineNodeOverrides
} from './pipeline-node-execution'
import {
  pipelineTestGateSchema,
  type PipelineRuntimeTarget,
  type PipelineTestEvidence,
  type PipelineTestGate
} from './pipeline-runtime'

export const MAX_AUTOMATION_PIPELINE_NODES = 32
export const DEFAULT_PIPELINE_STEPS = 64
export const MAX_PIPELINE_STEPS = 256

export type AutomationPipelineNode = {
  id: string
  name?: string
  prompt: string
  agent?: TuiAgent
  model?: string
  effort?: string
  join?: 'all'
  dependsOn?: string[]
  githubGate?: GitHubWorkflowGate
  testGate?: PipelineTestGate
  alignOnHighRisk?: boolean
  workerAttempts?: number
  workerLaunch?: { agent: TuiAgent; model?: string }
}
export type PipelineEdge = { from: string; to: string; when?: string }
export type AutomationPipeline = {
  nodes: AutomationPipelineNode[]
  edges?: PipelineEdge[]
  entry?: string | string[]
  maxSteps?: number
  harnessPolicy?: HarnessPolicy
}

export function pipelineGraph(pipeline: AutomationPipeline) {
  const nodes = pipeline.nodes.map(({ dependsOn, ...node }) =>
    dependsOn && dependsOn.length > 1 ? { ...node, join: 'all' as const } : node
  )
  const edges =
    pipeline.edges ??
    pipeline.nodes.flatMap(({ id, dependsOn }) =>
      (dependsOn ?? []).map((from): PipelineEdge => ({ from, to: id }))
    )
  const incoming = new Set(edges.map((edge) => edge.to))
  const entry =
    pipeline.entry === undefined
      ? nodes.filter((node) => !incoming.has(node.id)).map((node) => node.id)
      : [pipeline.entry].flat()
  return {
    nodes,
    edges,
    entry,
    maxSteps: pipeline.maxSteps ?? DEFAULT_PIPELINE_STEPS,
    ...(pipeline.harnessPolicy ? { harnessPolicy: pipeline.harnessPolicy } : {})
  }
}

export type PipelineGraph = ReturnType<typeof pipelineGraph> & {
  githubIssue?: GitHubWorkflowIssue
  runtimeTarget?: PipelineRuntimeTarget
  defaults?: PipelineExecutionDefaults
  overrides?: PipelineNodeOverrides
}
export type PipelineVisit = {
  taskId: string
  nodeId: string
  round: number
  parents: string[]
  next?: string[]
  rejected?: string[]
  hold?: string
  resolvedHold?: { question: string; answer: string }
  acceptance?: BugfixRegression
  github?: GitHubWorkflowEvidence
  test?: PipelineTestEvidence
  awaitingGitHubChecks?: true
  retryAttempt?: number
  testStartedAt?: number
  routeEvidence?: { by: 'coordinator' | 'mio'; at: number; reason?: 'worker-failed' }
  execution?: PipelineNodeExecution
}
export type PipelineExecution = {
  graph: PipelineGraph
  visits: PipelineVisit[]
  resolvedNodes?: Record<string, PipelineNodeExecution>
  stopped?: string
}

export function pipelineWorkerCanRetry(state: PipelineExecution, visit: PipelineVisit): boolean {
  const attempts = state.graph.nodes.find((node) => node.id === visit.nodeId)?.workerAttempts
  return !state.stopped && !visit.next && (visit.retryAttempt ?? 1) < (attempts ?? 1)
}

export function pipelineWorkerFailureStops(
  state: PipelineExecution,
  visit: PipelineVisit
): boolean {
  return !visit.next && !pipelineWorkerCanRetry(state, visit)
}

export const AutomationPipelineSchema = lazyZodSchema(() => {
  const id = z.string().regex(PIPELINE_NODE_ID_PATTERN)
  return z
    .strictObject({
      nodes: z
        .array(
          z.strictObject({
            id,
            name: z.string().trim().min(1).max(120).optional(),
            prompt: z.string().trim().min(1).max(8000),
            agent: PipelineNodeAgentSchema.optional(),
            model: PipelineNodeModelSchema.optional(),
            effort: PipelineNodeEffortSchema.optional(),
            join: z.literal('all').optional(),
            dependsOn: z.array(id).max(MAX_AUTOMATION_PIPELINE_NODES).optional(),
            githubGate: GitHubWorkflowGateSchema.optional(),
            testGate: pipelineTestGateSchema(id).optional(),
            alignOnHighRisk: z.boolean().optional(),
            workerAttempts: z.number().int().min(2).max(5).optional(),
            workerLaunch: z
              .strictObject({
                agent: z.custom<TuiAgent>(isTuiAgent, 'Unknown workflow agent'),
                model: z.string().trim().min(1).max(256).optional()
              })
              .optional()
          })
        )
        .min(1)
        .max(MAX_AUTOMATION_PIPELINE_NODES),
      edges: z
        .array(
          z.strictObject({ from: id, to: id, when: z.string().trim().min(1).max(500).optional() })
        )
        .max(1024)
        .optional(),
      entry: z.union([id, z.array(id).min(1).max(MAX_AUTOMATION_PIPELINE_NODES)]).optional(),
      maxSteps: z.number().int().min(1).max(MAX_PIPELINE_STEPS).optional(),
      harnessPolicy: harnessPolicySchema().optional()
    })
    .superRefine((pipeline, ctx) => {
      const issue = (message: string) => ctx.addIssue({ code: 'custom', message })
      if (pipeline.edges && pipeline.nodes.some((node) => node.dependsOn?.length)) {
        return issue('Use edges or dependsOn in one graph. Convert dependencies to edges first.')
      }
      const { nodes, edges, entry, maxSteps } = pipelineGraph(pipeline)
      const ids = new Set(nodes.map((node) => node.id))
      if (ids.size !== nodes.length) {
        return issue('Each pipeline node needs a unique id.')
      }
      if (edges.some(({ from, to }) => !ids.has(from) || !ids.has(to))) {
        return issue('An edge references an unknown node.')
      }
      if (new Set(edges.map(({ from, to }) => `${from}:${to}`)).size !== edges.length) {
        return issue('Duplicate directed edge.')
      }
      const hasGitHubGates = nodes.some(({ githubGate }) => githubGate)
      for (const node of nodes) {
        if (
          (node.workerAttempts || node.workerLaunch) &&
          (node.testGate || node.githubGate?.automatic)
        ) {
          return issue('Worker settings apply only to nodes that start a worker.')
        }
        const executionIssue = pipelineNodeConfigIssue(node)
        if (executionIssue) {
          return issue(executionIssue)
        }
        if (node.testGate && node.githubGate) {
          return issue('A workflow node can have only one gate.')
        }
        if (node.testGate) {
          const { passed, failed } = node.testGate
          const targets = [passed, failed].filter((target) => target !== undefined)
          if (
            'workingTree' in node.testGate &&
            node.testGate.operation === 'commit' &&
            (node.testGate.replay !== 'never' || !pipeline.harnessPolicy)
          ) {
            return issue('A commit gate requires a harness policy and can never replay silently.')
          }
          if ('workingTree' in node.testGate && hasGitHubGates) {
            return issue('A workflow with a GitHub gate needs tests that verify a clean commit.')
          }
          if (
            new Set(targets).size !== targets.length ||
            targets.some((to) => !edges.some((edge) => edge.from === node.id && edge.to === to))
          ) {
            return issue('A test gate needs distinct outgoing edges for its outcomes.')
          }
        }
        const gate = node.githubGate
        if (!gate) {
          continue
        }
        const targets =
          gate.kind === 'checks' ? [gate.passed, gate.failed] : [gate.merged, gate.changed]
        if (
          targets[0] === targets[1] ||
          targets.some((to) => !edges.some((edge) => edge.from === node.id && edge.to === to))
        ) {
          return issue('A GitHub gate needs two distinct outgoing edges for its outcomes.')
        }
        if (gate.kind === 'checks' && new Set(gate.required).size !== gate.required.length) {
          return issue('Required GitHub check names must be distinct.')
        }
      }
      if (!entry.length) {
        return issue('Select an entry for a graph with no zero-indegree nodes.')
      }
      if (entry.some((key) => !ids.has(key)) || new Set(entry).size !== entry.length) {
        return issue('Entry nodes must exist and be unique.')
      }
      if (entry.length > maxSteps) {
        return issue('The step limit must cover every entry node.')
      }
      const reachable = new Set(entry)
      for (const key of reachable) {
        for (const edge of edges) {
          if (edge.from === key) {
            reachable.add(edge.to)
          }
        }
      }
      if (reachable.size !== nodes.length) {
        issue('Every node must be reachable from an entry.')
      }
    })
})

export function assertPipelineTarget(
  automation: Pick<Automation, 'pipeline' | 'bot'> &
    Partial<
      Pick<Automation, 'agentId' | 'workspaceMode' | 'workspaceId' | 'surface' | 'reuseSession'>
    >
): void {
  if (!automation.pipeline) {
    return
  }
  const parsed = AutomationPipelineSchema.parse(automation.pipeline)
  if (automation.bot) {
    if (automation.bot.runsIn !== 'new' || automation.bot.resultsTo !== 'none') {
      throw new Error(
        'A pipeline runs in a dedicated bot chat. Use --runs-in new and --results-to none.'
      )
    }
  } else {
    if (
      automation.surface !== 'chat' ||
      automation.workspaceMode !== 'existing' ||
      !automation.workspaceId ||
      automation.reuseSession
    ) {
      throw new Error('A project workflow needs an existing workspace and a new coordinator chat.')
    }
    if (parsed.nodes.some((node) => node.githubGate)) {
      throw new Error('GitHub workflow gates need a bot workflow triggered by an issue.')
    }
  }
  const defaultAgent = automation.bot?.agentSetup?.agent ?? automation.agentId
  if (defaultAgent) {
    const setupLaunch = automation.bot?.agentSetup?.launch
    const model = setupLaunch?.model
    const effort = model ? setupLaunch?.options?.effort : undefined
    validatePipelineExecution(parsed.nodes, {
      agent: defaultAgent,
      ...(model ? { model } : {}),
      ...(effort ? { effort } : {})
    })
  }
}
