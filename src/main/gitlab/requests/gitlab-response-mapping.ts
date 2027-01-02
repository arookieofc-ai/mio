import { summarizeProviderChecks } from '../../../shared/source-control/checks/provider-check-summary'
import { gitLabPipelineJobOutcome } from '../../../shared/source-control/checks/gitlab/gitlab-pipeline-checks'
import type { CheckStatus } from '../../../shared/github/pull-requests/pull-request-types'
import type {
  GitLabIssueInfo,
  GitLabMilestone,
  GitLabWorkItem,
  MRInfo,
  MRState
} from '../../../shared/gitlab/gitlab-types'

type GitLabMilestoneRaw = {
  title?: string | null
  due_date?: string | null
  web_url?: string | null
} | null

function mapGitLabMilestone(raw: GitLabMilestoneRaw | undefined): GitLabMilestone | undefined {
  const title = typeof raw?.title === 'string' ? raw.title.trim() : ''
  if (!title) {
    return undefined
  }
  const dueOn =
    typeof raw?.due_date === 'string' && raw.due_date.trim() ? raw.due_date.trim() : null
  const url =
    typeof raw?.web_url === 'string' && raw.web_url.trim() ? raw.web_url.trim() : undefined
  return {
    title,
    ...(dueOn ? { dueOn } : {}),
    ...(url ? { url } : {})
  }
}

export function mapMRState(state: string, isDraft?: boolean): MRState {
  const s = state?.toLowerCase()
  if (s === 'merged' || s === 'closed' || s === 'locked') {
    return s
  }
  return isDraft ? 'draft' : 'opened'
}

type GitLabItemFields = {
  iid?: number
  title: string
  state: string
  web_url?: string
  url?: string
  updated_at?: string
}

type GitLabItemDetails = GitLabItemFields & {
  number?: number
  description?: string | null
  author?: { username?: string | null; avatar_url?: string | null } | null
}

// A blank description is known, while a list response can omit it entirely.
function itemDetails(data: GitLabItemDetails) {
  return {
    ...(typeof data.description === 'string' ? { description: data.description } : {}),
    ...(data.author?.username ? { author: data.author.username } : {}),
    ...(data.author?.avatar_url ? { authorAvatarUrl: data.author.avatar_url } : {})
  }
}

export function mapGitLabIssueInfo(
  data: GitLabItemDetails & {
    labels?: { name: string }[] | string[]
    due_date?: string | null
    milestone?: GitLabMilestoneRaw
  }
): GitLabIssueInfo {
  // glab commands vary between iid and number field names.
  const number = data.iid ?? data.number ?? 0
  const labels = (data.labels ?? []).map((l) => (typeof l === 'string' ? l : l.name))
  const milestone = mapGitLabMilestone(data.milestone)
  const dueDate =
    typeof data.due_date === 'string' && data.due_date.trim() ? data.due_date.trim() : null
  return {
    number,
    title: data.title,
    state: data.state?.toLowerCase() === 'opened' ? 'opened' : 'closed',
    url: data.web_url ?? data.url ?? '',
    labels,
    ...(dueDate ? { dueDate } : {}),
    ...(milestone ? { milestone } : {}),
    ...(data.updated_at ? { updatedAt: data.updated_at } : {}),
    ...itemDetails(data)
  }
}

type GitLabMRFields = {
  draft?: boolean
  /** Pre-14.0 servers send only this draft flag; glab's `mr view` JSON zero-fills `draft` beside it. */
  work_in_progress?: boolean
  target_branch?: string
  has_conflicts?: boolean
  /** Absent from list responses; null until GitLab persists a diff with commits. */
  changes_count?: string | null
  detailed_merge_status?: string
}

type GitLabMRRaw = GitLabItemDetails &
  GitLabMRFields & {
    updatedAt?: string
    sha?: string
    /** Deprecated since GitLab 15.6, but the only merge signal older instances return. */
    merge_status?: string
    head_pipeline?: { status?: string } | null
    pipeline?: { status?: string } | null
  }

export function mapMRInfo(data: GitLabMRRaw, pipelineStatus: CheckStatus): MRInfo {
  const mergeable = deriveMergeable(data)
  const mergeStateStatus = deriveMergeStateStatus(data, mergeable)
  return {
    number: data.iid ?? data.number ?? 0,
    title: data.title,
    state: mapMRState(data.state, data.draft || data.work_in_progress),
    url: data.web_url ?? data.url ?? '',
    pipelineStatus: settleManualPipelineStatus(data, pipelineStatus),
    updatedAt: data.updated_at ?? data.updatedAt ?? '',
    mergeable,
    ...(mergeStateStatus ? { mergeStateStatus } : {}),
    headSha: data.sha,
    baseRefName: data.target_branch,
    ...itemDetails(data)
  }
}

// A mergeable manual pipeline has no automatic work outstanding, but its manual stage has not passed.
export function settleManualPipelineStatus(
  data: GitLabMRRaw,
  pipelineStatus: CheckStatus
): CheckStatus {
  const raw = (data.head_pipeline ?? data.pipeline)?.status?.toLowerCase()
  return raw === 'manual' &&
    data.detailed_merge_status === 'mergeable' &&
    data.has_conflicts !== true
    ? 'neutral'
    : pipelineStatus
}

function deriveMergeable(data: GitLabMRRaw): MRInfo['mergeable'] {
  // GitLab marks merge requests without commits unmergeable (has_conflicts, broken_status), but
  // with no diff there is nothing to conflict.
  const noDiff = data.changes_count === null
  if (data.has_conflicts === true && !noDiff) {
    return 'CONFLICTING'
  }
  // Only positive mergeable is stable enough to enable merging; pending prerequisites remain unknown.
  if (data.detailed_merge_status === 'mergeable') {
    return 'MERGEABLE'
  }
  if (
    (data.detailed_merge_status === 'broken_status' || data.detailed_merge_status === 'conflict') &&
    !noDiff
  ) {
    return 'CONFLICTING'
  }
  // GitLab <15.6 supplies only legacy merge_status; trust its positive value while conflicts use has_conflicts.
  if (data.detailed_merge_status === undefined && data.merge_status === 'can_be_merged') {
    return 'MERGEABLE'
  }
  return 'UNKNOWN'
}

function deriveMergeStateStatus(
  data: GitLabMRRaw,
  mergeable: MRInfo['mergeable']
): string | undefined {
  if (mergeable === 'CONFLICTING') {
    return 'conflict'
  }
  if (mergeable === 'MERGEABLE') {
    return 'mergeable'
  }
  return data.detailed_merge_status?.toLowerCase() || undefined
}

export function derivePipelineStatus(
  rollup:
    | { status?: string; allowFailure?: boolean }[]
    | { status?: string }
    | string
    | null
    | undefined
): CheckStatus {
  if (!rollup) {
    return 'neutral'
  }
  if (typeof rollup === 'string') {
    return classifyPipelineString(rollup)
  }
  if (!Array.isArray(rollup)) {
    return classifyPipelineString(rollup.status ?? '')
  }
  // Share rollup rules so pipeline cards cannot diverge from Checks rows.
  const { state } = summarizeProviderChecks(rollup.map(gitLabPipelineJobOutcome))
  // The public status type uses neutral for no check results.
  return state === 'none' ? 'neutral' : state
}

type GitLabWorkItemRowFields = GitLabItemFields & {
  id?: number
  author?: { username?: string | null } | null
  labels?: ({ name: string } | string)[]
  due_date?: string | null
  milestone?: GitLabMilestoneRaw
}

type GitLabMRRawForWorkItem = GitLabWorkItemRowFields &
  GitLabMRFields & {
    source_branch?: string
    /** Different source/target projects identify fork MRs whose start points may need special routing. */
    source_project_id?: number
    target_project_id?: number
  }

export function mapMRToWorkItem(
  data: GitLabMRRawForWorkItem,
  repoId: string,
  projectRef?: GitLabWorkItem['projectRef']
): GitLabWorkItem {
  const labels = (data.labels ?? []).map((l) => (typeof l === 'string' ? l : l.name))
  const number = data.iid ?? 0
  const milestone = mapGitLabMilestone(data.milestone)
  return {
    // Provider prefix prevents equal GitHub PR and GitLab MR numbers from colliding.
    id: `gitlab-mr-${data.id ?? `${repoId}-${number}`}`,
    type: 'mr',
    number,
    title: data.title,
    state: mapMRState(data.state, data.draft || data.work_in_progress),
    url: data.web_url ?? data.url ?? '',
    labels,
    ...(milestone ? { milestone } : {}),
    updatedAt: data.updated_at ?? '',
    author: data.author?.username ?? null,
    branchName: data.source_branch,
    baseRefName: data.target_branch,
    isCrossRepository:
      data.source_project_id !== undefined &&
      data.target_project_id !== undefined &&
      data.source_project_id !== data.target_project_id,
    repoId,
    ...(data.has_conflicts !== undefined || data.detailed_merge_status !== undefined
      ? { mergeable: deriveMergeable(data) }
      : {}),
    ...(projectRef ? { projectRef } : {})
  }
}

export function mapIssueToWorkItem(
  data: GitLabWorkItemRowFields,
  repoId: string,
  projectRef?: GitLabWorkItem['projectRef']
): GitLabWorkItem {
  const labels = (data.labels ?? []).map((l) => (typeof l === 'string' ? l : l.name))
  const number = data.iid ?? 0
  const state = data.state?.toLowerCase() === 'opened' ? 'opened' : 'closed'
  const milestone = mapGitLabMilestone(data.milestone)
  const dueDate =
    typeof data.due_date === 'string' && data.due_date.trim() ? data.due_date.trim() : null
  return {
    id: `gitlab-issue-${data.id ?? `${repoId}-${number}`}`,
    type: 'issue',
    number,
    title: data.title,
    state,
    url: data.web_url ?? data.url ?? '',
    labels,
    ...(dueDate ? { dueDate } : {}),
    ...(milestone ? { milestone } : {}),
    updatedAt: data.updated_at ?? '',
    author: data.author?.username ?? null,
    repoId,
    ...(projectRef ? { projectRef } : {})
  }
}

function classifyPipelineString(status: string): CheckStatus {
  const s = status.toLowerCase()
  if (s === 'success') {
    return 'success'
  }
  if (s === 'failed' || s === 'action_required') {
    return 'failure'
  }
  // Manual triggers can still block merging; skipped and canceled pipelines stay neutral.
  if (
    s === 'manual' ||
    s === 'created' ||
    s === 'pending' ||
    s === 'running' ||
    s === 'waiting_for_callback' ||
    s === 'waiting_for_resource' ||
    s === 'preparing' ||
    s === 'scheduled'
  ) {
    return 'pending'
  }
  return 'neutral'
}
