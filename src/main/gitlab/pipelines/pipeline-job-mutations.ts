import type {
  GitLabJobTraceResult,
  GitLabPipelineJob,
  GitLabRetryJobResult
} from '../../../shared/gitlab/gitlab-types'
import type { IssueSourcePreference } from '../../../shared/repository/repo-types'
import { withGlabRequestSlot } from '../requests/glab-request-admission'
import {
  classifyJobLogError,
  glabMutationFailure,
  isMissingJobLogError
} from '../requests/glab-error-classification'
import { glabHostnameArgs, glabRepoExecOptions } from '../projects/gitlab-project-ref-resolution'
import { glabExecFileAsync } from '../../git/command-runner/hosted-cli/glab-exec-file'
import type { LocalGitExecOptions } from '../projects/gitlab-known-host-probe'
import type { ProjectRef } from '../projects/project-ref-parser'
import { encodedProject } from '../projects/project-path-encoding'
import { mapGitLabPipelineJobFields, type GitLabRawJob } from './gitlab-pipeline-job-fields'
import { withProjectRef } from '../merge-requests/merge-request-project-resolution'
import {
  codeHostFailure,
  classifiedFailure
} from '../../../shared/source-control/code-host-failure-copy'

// Large traces need more than the runner default; the renderer also bounds the call.
const JOB_TRACE_EXEC_TIMEOUT_MS = 60_000
const OMITTED_TRACE_HEAD =
  '[Earlier log output omitted: this job log is too large to load in full.]'

/** Drops the line the capture cut in half, unless that line is all the tail holds. */
function markOmittedTraceHead(tail: string): string {
  const firstLineBreak = tail.indexOf('\n')
  const wholeLines = firstLineBreak === -1 ? '' : tail.slice(firstLineBreak + 1)
  return `${OMITTED_TRACE_HEAD}\n${wholeLines || tail}`
}

function mapRetriedPipelineJob(
  data: GitLabRawJob & { pipeline?: { id?: number | null } | null },
  fallbackJobId: number,
  projectRef: ProjectRef
): GitLabPipelineJob {
  return {
    id: data.id ?? fallbackJobId,
    projectRef,
    ...(typeof data.pipeline?.id === 'number' ? { pipelineId: data.pipeline.id } : {}),
    ...mapGitLabPipelineJobFields(data)
  }
}

export async function getJobTrace(
  repoPath: string,
  jobId: number,
  preference?: IssueSourcePreference,
  connectionId?: string | null,
  projectRef?: ProjectRef | null,
  localGitOptions: LocalGitExecOptions = {}
): Promise<GitLabJobTraceResult> {
  return withProjectRef<GitLabJobTraceResult>(
    repoPath,
    preference,
    connectionId,
    projectRef,
    async (projectRef) => {
      return withGlabRequestSlot(
        async () => {
          const { stdout, stdoutTruncated } = await glabExecFileAsync(
            [
              'api',
              ...glabHostnameArgs(projectRef, connectionId),
              `projects/${encodedProject(projectRef.path)}/jobs/${jobId}/trace`
            ],
            {
              ...glabRepoExecOptions(repoPath, connectionId, localGitOptions),
              timeout: JOB_TRACE_EXEC_TIMEOUT_MS,
              // Why: a failing job's cause sits at the end of its log, keep that tail, not an error.
              allowTruncatedOutput: true
            }
          )
          return { ok: true, trace: stdoutTruncated ? markOmittedTraceHead(stdout) : stdout }
        },
        (err) => {
          const msg = err instanceof Error ? err.message : String(err)
          // Jobs canceled before starting can 404 with no trace; present an empty log.
          if (isMissingJobLogError(msg)) {
            return { ok: true, trace: '' }
          }
          return classifiedFailure(classifyJobLogError(msg))
        }
      )
    },
    codeHostFailure('gitlab.projectUnresolved'),
    localGitOptions
  )
}

export async function retryJob(
  repoPath: string,
  jobId: number,
  preference?: IssueSourcePreference,
  connectionId?: string | null,
  projectRef?: ProjectRef | null,
  localGitOptions: LocalGitExecOptions = {}
): Promise<GitLabRetryJobResult> {
  return withProjectRef<GitLabRetryJobResult>(
    repoPath,
    preference,
    connectionId,
    projectRef,
    async (projectRef) => {
      return withGlabRequestSlot(async () => {
        const { stdout } = await glabExecFileAsync(
          [
            'api',
            ...glabHostnameArgs(projectRef, connectionId),
            '-X',
            'POST',
            `projects/${encodedProject(projectRef.path)}/jobs/${jobId}/retry`
          ],
          glabRepoExecOptions(repoPath, connectionId, localGitOptions)
        )
        const trimmed = stdout.trim()
        return {
          ok: true,
          ...(trimmed ? { job: mapRetriedPipelineJob(JSON.parse(trimmed), jobId, projectRef) } : {})
        }
      }, glabMutationFailure)
    },
    codeHostFailure('gitlab.projectUnresolved'),
    localGitOptions
  )
}
