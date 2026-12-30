import type { PipelineRun } from '../github/issue-flow/pipeline-run'
import type { GitLabProjectRef } from '../gitlab/gitlab-types'
import type { GitHubRepositoryIdentity } from '../github/repositories/repository-identity'

export type QaProject =
  | (GitLabProjectRef & { provider?: 'gitlab' })
  | (GitHubRepositoryIdentity & { provider: 'github'; host: string })

export type QaRule = {
  cwd: string
  command: string
  project: QaProject | null
  ai: boolean
  automatic?: boolean
}

export type QaFeedback = { id: string; author: string; body: string; url?: string }
export type QaTicket = { number: number; url: string }
export type QaDecision = 'accepted' | 'manual' | 'deferred' | 'returned'
export type QaRun = {
  id: string
  automationId: string
  workspaceId: string
  title: string
  rule: QaRule
  pipeline: PipelineRun
  revision: number
  test?: { passed: boolean; output: string; sha?: string }
  ticket?: QaTicket
  feedback: QaFeedback[]
  summary?: string
  decision?: QaDecision
  error?: string
}
export type QaAction =
  | { type: 'read' | 'disable' }
  | { type: 'start'; command: string; submit: boolean; ai: boolean; automatic: boolean }
  | { type: 'attach'; number: number }
  | { type: 'decide'; decision: QaDecision }
  | { type: 'retry' }

export type QaRequest = {
  automationId: string
  runId?: string
  revision?: number
  action: QaAction
}
export type QaView = {
  cwd: string
  rule?: QaRule
  run?: QaRun
  history: { at: number; event: string }[]
}
export type QaApi = (request: QaRequest) => Promise<QaView | null>
