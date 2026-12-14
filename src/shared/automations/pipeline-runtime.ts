import * as z from 'zod'
import { bugfixRegressionSchema, type RegressionEvidence } from './bugfix-regression'
import type { BugfixRisk } from './bugfix-risk'
import type { CodeReviewSummary } from '../code-review/builtin-review-types'
import type { AutomationPrecheckResult } from './history/automation-run'
import {
  DEFAULT_AUTOMATION_PRECHECK_TIMEOUT_SECONDS,
  MAX_AUTOMATION_PRECHECK_TIMEOUT_SECONDS
} from './launch/automation-precheck'
import type { GitHubWorkflowGate } from './github-workflow-gate'

export const WORKFLOW_COMMAND_SHELLS = [
  'auto',
  'powershell',
  'pwsh',
  'cmd',
  'bash',
  'sh',
  'wsl'
] as const
export type WorkflowCommandShell = (typeof WORKFLOW_COMMAND_SHELLS)[number]

export function pipelineTestGateSchema(id: z.ZodString) {
  const common = {
    command: z.string().trim().min(1).max(4000),
    timeoutSeconds: z
      .number()
      .int()
      .min(1)
      .max(MAX_AUTOMATION_PRECHECK_TIMEOUT_SECONDS)
      .default(DEFAULT_AUTOMATION_PRECHECK_TIMEOUT_SECONDS)
  }
  return z.union([
    z.strictObject({
      ...common,
      workingTree: z.literal(true),
      operation: z.enum(['baseline', 'reproduce', 'verify-fix']),
      regression: z.union([bugfixRegressionSchema, z.literal('from-run')]),
      projectVerify: z.string().trim().min(1).max(4000).optional(),
      shell: z.enum(WORKFLOW_COMMAND_SHELLS).optional(),
      replay: z.literal('never').optional(),
      maxAttempts: z.number().int().min(1).max(5).optional(),
      passed: id.optional(),
      failed: id.optional()
    }),
    z.strictObject({ ...common, passed: id, failed: id }),
    z.strictObject({
      ...common,
      workingTree: z.literal(true),
      shell: z.enum(WORKFLOW_COMMAND_SHELLS).optional(),
      replay: z.literal('never').optional(),
      operation: z.enum(['review', 'commit', 'completion']).optional(),
      maxAttempts: z.number().int().min(1).max(5).optional(),
      passed: id.optional(),
      failed: id.optional()
    })
  ])
}

export type PipelineTestGate = z.output<ReturnType<typeof pipelineTestGateSchema>>
export type PipelineShellFileEvidence =
  | { state: 'unavailable' }
  | {
      state: 'observed'
      opens: { path: string; read: boolean; write: boolean }[]
      truncated: boolean
    }

export type PipelineTestEvidence = AutomationPrecheckResult & {
  regression?: RegressionEvidence
  headSha?: string
  commitSha?: string
  commitPaths?: string[]
  commitMessage?: string
  commitRisk?: BugfixRisk
  reviewSummary?: CodeReviewSummary
  shellFiles?: PipelineShellFileEvidence
}
export type PipelineRuntimeTarget = { cwd: string; connectionId?: string; workspaceId?: string }

export function runtimePipelineNode(node?: {
  testGate?: PipelineTestGate
  githubGate?: GitHubWorkflowGate
}): boolean {
  return Boolean(node?.testGate || node?.githubGate?.automatic)
}
