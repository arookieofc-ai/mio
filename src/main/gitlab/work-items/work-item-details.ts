import { gitLabProjectReader } from '../projects/gitlab-project-resource'
import type {
  GitLabAssignableUser,
  GitLabWorkItemDetails
} from '../../../shared/gitlab/gitlab-types'
import type { IssueSourcePreference } from '../../../shared/repository/repo-types'
import {
  derivePipelineStatus,
  mapIssueToWorkItem,
  mapMRToWorkItem,
  settleManualPipelineStatus
} from '../requests/gitlab-response-mapping'
import { mapGitLabUser, type GitLabRawUser } from '../projects/gitlab-assignable-user-mapping'
import { fetchDiscussionComments } from '../merge-requests/mr-discussion-notes'
import { fetchMRFiles } from '../merge-requests/mr-file-diffs'
import {
  fetchMRApprovalState,
  fetchMRReviewers
} from '../merge-requests/mr-reviewers-and-approvals'
import { fetchPipelineJobs } from '../pipelines/pipeline-job-graph'
import { GitLabIncompletePaginationError } from '../requests/gitlab-paginated-list'
import { gitLabRunTimes } from '../pipelines/gitlab-run-times'
import { withGlabRequestSlot } from '../requests/glab-request-admission'
import type { LocalGitExecOptions } from '../projects/gitlab-known-host-probe'
import { resolvePreferredProject } from '../issues/gitlab-issue-source-resolution'
import type { ProjectRef } from '../projects/project-ref-parser'

type GitLabRawIssue = Parameters<typeof mapIssueToWorkItem>[0] & {
  description?: string | null
  assignees?: { username?: string | null }[] | null
}

type GitLabRawPipeline = {
  id?: number
  status?: string
  web_url?: string | null
  sha?: string | null
  ref?: string | null
  started_at?: string | null
  finished_at?: string | null
}

type GitLabRawMR = Parameters<typeof mapMRToWorkItem>[0] & {
  description?: string | null
  sha?: string
  diff_refs?: { base_sha?: string; head_sha?: string; start_sha?: string } | null
  head_pipeline?: GitLabRawPipeline | null
  pipeline?: GitLabRawPipeline | null
  reviewers?: GitLabRawUser[] | null
}

/** Return null for unresolved/unloadable items; include discussion, pipeline and optional review metadata. */
export async function getWorkItemDetails(
  repoPath: string,
  iid: number,
  type: 'issue' | 'mr',
  preference?: IssueSourcePreference,
  connectionId?: string | null,
  projectRefOverride?: ProjectRef | null,
  localGitOptions: LocalGitExecOptions = {},
  options: { includeReviewDetails?: boolean; markViewerComments?: boolean } = {}
): Promise<GitLabWorkItemDetails | null> {
  // Retain the list row's selected project to avoid same-number fork/upstream collisions.
  const projectRef =
    projectRefOverride ??
    (await resolvePreferredProject(repoPath, preference, connectionId, localGitOptions))
  if (!projectRef) {
    return null
  }
  return withGlabRequestSlot(
    async () => {
      return await fetchProjectWorkItemDetails(
        repoPath,
        projectRef,
        iid,
        type === 'issue' ? 'issue' : 'mr',
        connectionId,
        localGitOptions,
        options
      )
    },
    () => null
  )
}

async function fetchProjectWorkItemDetails(
  repoPath: string,
  projectRef: ProjectRef,
  iid: number,
  type: 'issue' | 'mr',
  connectionId?: string | null,
  localGitOptions: LocalGitExecOptions = {},
  options: { includeReviewDetails?: boolean; markViewerComments?: boolean } = {}
): Promise<GitLabWorkItemDetails | null> {
  const read = gitLabProjectReader(repoPath, projectRef, connectionId, localGitOptions)
  const resource = type === 'issue' ? 'issues' : 'merge_requests'
  // Checks polling can skip viewer lookup with the other review details.
  const markViewer =
    type === 'issue'
      ? options.markViewerComments !== false
      : (options.markViewerComments ?? options.includeReviewDetails !== false)
  const [response, comments] = await Promise.all([
    read(`/${resource}/${iid}`),
    fetchDiscussionComments(
      repoPath,
      projectRef,
      type,
      iid,
      connectionId,
      localGitOptions,
      markViewer
    )
  ])
  // The renderer supplies Mio repoId; main knows only the repository path.
  if (type === 'issue') {
    const raw: GitLabRawIssue = JSON.parse(response.stdout)
    const { repoId: _repoId, ...item } = mapIssueToWorkItem(raw, projectRef.path, projectRef)
    return {
      item,
      body: raw.description ?? '',
      comments,
      assignees: (raw.assignees ?? [])
        .map((a) => a?.username)
        .filter((u): u is string => typeof u === 'string')
    }
  }
  const mrRaw: GitLabRawMR = JSON.parse(response.stdout)
  const { repoId: _repoId, ...item } = mapMRToWorkItem(mrRaw, projectRef.path, projectRef)
  const rawPipeline = mrRaw.head_pipeline ?? mrRaw.pipeline
  const pipelineId = rawPipeline?.id
  const pipelineJobs =
    typeof pipelineId === 'number'
      ? await fetchPipelineJobs(
          repoPath,
          projectRef,
          pipelineId,
          connectionId,
          localGitOptions
        ).catch((error: unknown) => {
          // A partial job list must fail the read so Checks and the dialog keep what they showed.
          if (error instanceof GitLabIncompletePaginationError) {
            throw error
          }
          return []
        })
      : undefined
  // Checks needs pipeline/discussion data without the dialog's optional review enrichment.
  const includeReviewDetails = options.includeReviewDetails !== false
  const [reviewers, approvalState, files] = await Promise.all([
    includeReviewDetails
      ? fetchMRReviewers(repoPath, projectRef, iid, connectionId, localGitOptions).catch(() =>
          (mrRaw.reviewers ?? []).map(mapGitLabUser).filter((u): u is GitLabAssignableUser => !!u)
        )
      : [],
    includeReviewDetails
      ? fetchMRApprovalState(repoPath, projectRef, iid, connectionId, localGitOptions).catch(
          () => undefined
        )
      : undefined,
    includeReviewDetails
      ? fetchMRFiles(repoPath, projectRef, iid, connectionId, localGitOptions).catch(() => [])
      : []
  ])
  return {
    item,
    body: mrRaw.description ?? '',
    comments,
    headSha: mrRaw.sha,
    baseSha: mrRaw.diff_refs?.base_sha,
    startSha: mrRaw.diff_refs?.start_sha,
    files,
    ...(typeof pipelineId === 'number'
      ? {
          pipeline: {
            id: pipelineId,
            status: rawPipeline?.status ?? '',
            // The MR aggregate's own rule on this same reply, so both read one verdict.
            checkStatus: settleManualPipelineStatus(mrRaw, derivePipelineStatus(rawPipeline)),
            webUrl: rawPipeline?.web_url ?? null,
            ...(rawPipeline?.sha ? { sha: rawPipeline.sha } : {}),
            ...(rawPipeline?.ref ? { ref: rawPipeline.ref } : {}),
            ...(rawPipeline ? gitLabRunTimes(rawPipeline) : {})
          }
        }
      : {}),
    ...(pipelineJobs !== undefined ? { pipelineJobs } : {}),
    reviewers,
    ...(approvalState ? { approvalState } : {})
  }
}
