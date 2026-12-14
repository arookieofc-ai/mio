import type { MioSessionId } from '../../../../../shared/agent-session/identity/mio-session-address'
import type { AutomationPipeline } from '../../../../../shared/automations/automation-pipeline'
import type { BugfixRegression } from '../../../../../shared/automations/bugfix-regression'
import type {
  GitHubWorkflowEvidence,
  GitHubWorkflowIssue
} from '../../../../../shared/automations/github-workflow-gate'
import type {
  PipelineExecutionDefaults,
  PipelineNodeExecution,
  PipelineNodeExecutionOverride,
  PipelineNodeOverrides
} from '../../../../../shared/automations/pipeline-node-execution'
import type { RunRow, TaskRow } from '../orchestration-records'
import type {
  PipelineRuntimeTarget,
  PipelineTestEvidence
} from '../../../../../shared/automations/pipeline-runtime'

export type PipelineCoordinator = Pick<
  RunRow,
  | 'id'
  | 'consumer_generation'
  | 'coordinator_mio_session_id'
  | 'coordinator_mio_session_id_generation'
  | 'coordinator_handle'
  | 'coordinator_pane_key'
>

export type PipelineRoute =
  | { next: string[]; reason?: string; acceptance?: BugfixRegression }
  | { hold: string }
  | { retryWorker: true }
  | { startTest: true }
  | { stopTest: string }
export type PipelineRuntimeReport = { result: string; test?: PipelineTestEvidence }

export type PipelineRouteResult = {
  task: TaskRow
  stopped: string | undefined
  hold?: string
  resolvedHold?: { question: string; answer: string }
  runtimeCwd?: string
  github?: GitHubWorkflowEvidence
}

export type PipelineOverrideResult = {
  nodeId: string
  override: PipelineNodeExecutionOverride | null
  resolved: PipelineNodeExecution
  updatedVisitTaskIds: string[]
}

export type PipelineWrite =
  | {
      kind: 'create'
      runId: string
      sessionId: MioSessionId
      objective: string
      pipeline: AutomationPipeline
      context: string
      githubIssue?: GitHubWorkflowIssue
      runtimeTarget?: PipelineRuntimeTarget
      defaults?: PipelineExecutionDefaults
      overrides?: PipelineNodeOverrides
    }
  | {
      kind: 'route'
      run: PipelineCoordinator
      taskId: string
      decision: PipelineRoute
      github?: GitHubWorkflowEvidence
      automatic?: PipelineRuntimeReport
    }
  | {
      kind: 'override'
      run: PipelineCoordinator
      nodeId: string
      override: PipelineNodeExecutionOverride | null
    }

export type PipelineWriteRequest = {
  id: number
  path: string
  closed: Int32Array<SharedArrayBuffer>
  write: PipelineWrite
}

export type PipelineWriteResponse =
  | { id: number; ok: true; result: PipelineRouteResult | PipelineOverrideResult | null }
  | { id: number; ok: false; error: string; code?: string }
