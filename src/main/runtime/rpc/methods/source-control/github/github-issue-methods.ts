import { workspaceMethod } from '../../method-by-permission'
import { UploadGitHubAttachment } from '../../../../../../shared/rpc-contract/github/github-attachment-params'
import { claimClipboardImageUpload } from '../../clipboard/clipboard'
import {
  CreateIssue,
  Issue,
  IssueComment,
  UpdateIssue
} from '../../../../../../shared/rpc-contract/github/github-issue-params'

export const GITHUB_ISSUE_METHODS = [
  workspaceMethod('github.uploadAttachment', UploadGitHubAttachment, (params, ctx) =>
    ctx.runtime.uploadGitHubAttachment(
      params,
      claimClipboardImageUpload(params.uploadId, ctx),
      ctx.signal
    )
  ),
  workspaceMethod('github.issue', Issue, async (params, { runtime }) =>
    runtime.getRepoIssue(params.repo, params.number, params.ownerRepo)
  ),
  workspaceMethod('github.createIssue', CreateIssue, async (params, { runtime }) => {
    const fields =
      params.labels !== undefined || params.assignees !== undefined
        ? { labels: params.labels, assignees: params.assignees }
        : undefined
    return fields
      ? runtime.createRepoIssue(params.repo, params.title, params.body, fields)
      : runtime.createRepoIssue(params.repo, params.title, params.body)
  }),
  workspaceMethod('github.updateIssue', UpdateIssue, async (params, { runtime }) =>
    runtime.updateRepoIssue(
      params.repo,
      params.number,
      params.updates,
      ...(params.ownerRepo ? ([params.ownerRepo] as const) : ([] as const))
    )
  ),
  workspaceMethod('github.addIssueComment', IssueComment, async (params, { runtime }) =>
    params.type
      ? runtime.addRepoIssueComment(
          params.repo,
          params.number,
          params.body,
          params.prRepo ?? null,
          params.type
        )
      : runtime.addRepoIssueComment(params.repo, params.number, params.body, params.prRepo ?? null)
  )
]
