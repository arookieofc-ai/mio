import type { GitLabIssueUpdate } from '../../../shared/gitlab/gitlab-types'
import type { IssueSourcePreference } from '../../../shared/repository/repo-types'
import { withGlabRequestSlot } from '../requests/glab-request-admission'
import { classifyGlabError } from '../requests/glab-error-classification'
import type { LocalGitExecOptions } from '../projects/gitlab-known-host-probe'
import { glabExecFileAsync } from '../../git/command-runner/hosted-cli/glab-exec-file'
import {
  glabHostEnvOptions,
  glabHostnameArgs,
  glabRepoExecOptions
} from '../projects/gitlab-project-ref-resolution'
import { resolvePreferredProject } from './gitlab-issue-source-resolution'
import type { ProjectRef } from '../projects/project-ref-parser'
import { encodedProject } from '../projects/project-path-encoding'
import {
  codeHostFailure,
  combinedClassifiedFailure
} from '../../../shared/source-control/code-host-failure-copy'
import type { ClassifiedError } from '../../../shared/errors/classified-error'

/** Mutate the preference-selected project so equal origin/upstream issue numbers cannot retarget edits. */
export async function updateIssue(
  repoPath: string,
  issueNumber: number,
  updates: GitLabIssueUpdate,
  preference?: IssueSourcePreference,
  connectionId?: string | null,
  projectRefOverride?: ProjectRef | null,
  localGitOptions: LocalGitExecOptions = {}
): Promise<{ ok: true } | { ok: false; error: string }> {
  const projectRef =
    projectRefOverride ??
    (await resolvePreferredProject(repoPath, preference, connectionId, localGitOptions))
  if (!projectRef) {
    return codeHostFailure('gitlab.projectUnresolved')
  }

  const repoFlag = projectRef.path
  const errors: ClassifiedError[] = []
  const runUpdate = (buildArgs: () => string[], useHostEnv = false) =>
    withGlabRequestSlot(
      () =>
        glabExecFileAsync(buildArgs(), {
          ...glabRepoExecOptions(repoPath, connectionId, localGitOptions),
          ...(useHostEnv ? glabHostEnvOptions(projectRef) : {})
        }),
      (error) => {
        errors.push(classifyGlabError(error instanceof Error ? error.message : String(error)))
      }
    )

  if (updates.state) {
    // glab already-state transitions exit 0; any rejected command remains a real failure.
    await runUpdate(
      () => [
        'issue',
        updates.state === 'closed' ? 'close' : 'reopen',
        String(issueNumber),
        '-R',
        repoFlag
      ],
      true
    )
  }

  if (updates.body !== undefined) {
    await runUpdate(() => [
      'api',
      ...glabHostnameArgs(projectRef, connectionId),
      '-X',
      'PUT',
      `projects/${encodedProject(repoFlag)}/issues/${issueNumber}`,
      '-f',
      `description=${updates.body}`
    ])
  }

  const edits: string[] = []
  if (updates.title) {
    edits.push('--title', updates.title)
  }
  for (const label of updates.addLabels ?? []) {
    edits.push('--label', label)
  }
  for (const label of updates.removeLabels ?? []) {
    edits.push('--unlabel', label)
  }
  // Bare --assignee replaces everyone; + and - prefixes perform incremental edits (glab >=1.22).
  for (const assignee of updates.addAssignees ?? []) {
    edits.push(`--assignee=+${assignee}`)
  }
  for (const assignee of updates.removeAssignees ?? []) {
    edits.push(`--assignee=-${assignee}`)
  }

  if (edits.length > 0) {
    await runUpdate(() => ['issue', 'update', String(issueNumber), '-R', repoFlag, ...edits], true)
  }

  if (errors.length > 0) {
    return combinedClassifiedFailure(errors)
  }
  return { ok: true }
}
