import type {
  GitLabCommentResult,
  GitLabDiscussionResolveResult,
  GitLabMRInlineCommentInput,
  GitLabMRReviewersUpdateResult
} from '../../../shared/gitlab/gitlab-types'
import type { IssueSourcePreference } from '../../../shared/repository/repo-types'
import { withGlabRequestSlot } from '../requests/glab-request-admission'
import { glabMutationFailure } from '../requests/glab-error-classification'
import { mapCreatedGitLabNote, type CreatedGitLabNote } from '../requests/gitlab-created-note'
import { gitLabProjectWriter } from '../projects/gitlab-project-resource'
import { mapGitLabReviewer, type GitLabRawUser } from '../projects/gitlab-assignable-user-mapping'
import type { LocalGitExecOptions } from '../projects/gitlab-known-host-probe'
import type { ProjectRef } from '../projects/project-ref-parser'
import { withProjectRef } from './merge-request-project-resolution'
import { codeHostFailure } from '../../../shared/source-control/code-host-failure-copy'

export async function addMRComment(
  repoPath: string,
  iid: number,
  body: string,
  preference?: IssueSourcePreference,
  connectionId?: string | null,
  projectRef?: ProjectRef | null,
  localGitOptions: LocalGitExecOptions = {}
): Promise<GitLabCommentResult> {
  return withProjectRef<GitLabCommentResult>(
    repoPath,
    preference,
    connectionId,
    projectRef,
    async (projectRef) => {
      const write = gitLabProjectWriter(repoPath, projectRef, connectionId, localGitOptions)
      return withGlabRequestSlot(
        async () => {
          const { stdout } = await write('POST', `/merge_requests/${iid}/notes`, `body=${body}`)
          const note: CreatedGitLabNote = JSON.parse(stdout)
          return { ok: true, comment: mapCreatedGitLabNote(note, body) }
        },
        (err) => ({ ok: false, error: err instanceof Error ? err.message : String(err) })
      )
    },
    codeHostFailure('gitlab.projectUnresolved'),
    localGitOptions
  )
}

export async function addMRInlineComment(
  repoPath: string,
  iid: number,
  input: GitLabMRInlineCommentInput,
  preference?: IssueSourcePreference,
  connectionId?: string | null,
  projectRef?: ProjectRef | null,
  localGitOptions: LocalGitExecOptions = {}
): Promise<GitLabCommentResult> {
  return withProjectRef<GitLabCommentResult>(
    repoPath,
    preference,
    connectionId,
    projectRef,
    async (projectRef) => {
      const write = gitLabProjectWriter(repoPath, projectRef, connectionId, localGitOptions)
      const body = input.body.trim()
      if (!body) {
        return codeHostFailure('gitlab.commentBodyRequired')
      }
      return withGlabRequestSlot(async () => {
        // glab sends POST fields as JSON and rejects bracketed names there, so the position goes in the query.
        const position = new URLSearchParams({
          'position[position_type]': 'text',
          'position[base_sha]': input.baseSha,
          'position[start_sha]': input.startSha,
          'position[head_sha]': input.headSha,
          'position[old_path]': input.oldPath ?? input.path,
          'position[new_path]': input.path,
          'position[new_line]': String(input.line),
          ...(input.oldLine !== undefined ? { 'position[old_line]': String(input.oldLine) } : {})
        })
        const { stdout } = await write(
          'POST',
          `/merge_requests/${iid}/discussions?${position}`,
          `body=${body}`
        )
        const data: {
          id?: string
          notes?: (CreatedGitLabNote & {
            position?: { new_path?: string; new_line?: number } | null
          })[]
        } = JSON.parse(stdout)
        const note = data.notes?.[0]
        const { isBot, ...comment } = mapCreatedGitLabNote(note ?? {}, body)
        return {
          ok: true,
          comment: {
            ...comment,
            threadId: data.id,
            isResolved: false,
            isBot,
            path: note?.position?.new_path ?? input.path,
            line: note?.position?.new_line ?? input.line
          }
        }
      }, glabMutationFailure)
    },
    codeHostFailure('gitlab.projectUnresolved'),
    localGitOptions
  )
}

export async function resolveMRDiscussion(
  repoPath: string,
  iid: number,
  discussionId: string,
  resolved: boolean,
  preference?: IssueSourcePreference,
  connectionId?: string | null,
  projectRef?: ProjectRef | null,
  localGitOptions: LocalGitExecOptions = {}
): Promise<GitLabDiscussionResolveResult> {
  return withProjectRef<GitLabDiscussionResolveResult>(
    repoPath,
    preference,
    connectionId,
    projectRef,
    async (projectRef) => {
      const write = gitLabProjectWriter(repoPath, projectRef, connectionId, localGitOptions)
      const trimmedDiscussionId = discussionId.trim()
      if (!trimmedDiscussionId) {
        return codeHostFailure('gitlab.discussionIdRequired')
      }
      return withGlabRequestSlot(async () => {
        // GitLab resolves the entire discussion, not an individual note.
        await write(
          'PUT',
          `/merge_requests/${iid}/discussions/${encodeURIComponent(trimmedDiscussionId)}`,
          `resolved=${resolved ? 'true' : 'false'}`
        )
        return { ok: true }
      }, glabMutationFailure)
    },
    codeHostFailure('gitlab.projectUnresolved'),
    localGitOptions
  )
}

export async function updateMRReviewers(
  repoPath: string,
  iid: number,
  reviewerIds: number[],
  preference?: IssueSourcePreference,
  connectionId?: string | null,
  projectRef?: ProjectRef | null,
  localGitOptions: LocalGitExecOptions = {}
): Promise<GitLabMRReviewersUpdateResult> {
  return withProjectRef<GitLabMRReviewersUpdateResult>(
    repoPath,
    preference,
    connectionId,
    projectRef,
    async (projectRef) => {
      const write = gitLabProjectWriter(repoPath, projectRef, connectionId, localGitOptions)
      return withGlabRequestSlot(async () => {
        const { stdout } = await write(
          'PUT',
          `/merge_requests/${iid}`,
          `reviewer_ids=${reviewerIds.join(',')}`
        )
        const data: { reviewers?: GitLabRawUser[] } = JSON.parse(stdout)
        return {
          ok: true,
          reviewers: (data.reviewers ?? []).map(mapGitLabReviewer).filter((user) => user !== null)
        }
      }, glabMutationFailure)
    },
    codeHostFailure('gitlab.projectUnresolved'),
    localGitOptions
  )
}
