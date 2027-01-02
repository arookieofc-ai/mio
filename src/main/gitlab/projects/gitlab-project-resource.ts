import { glabExecFileAsync } from '../../git/command-runner/hosted-cli/glab-exec-file'
import type { LocalGitExecOptions } from './gitlab-known-host-probe'
import { glabHostnameArgs, glabRepoExecOptions } from './gitlab-project-ref-resolution'
import type { ProjectRef } from './project-ref-parser'
import { encodedProject } from './project-path-encoding'

export function gitLabProjectReader(
  repoPath: string,
  projectRef: ProjectRef,
  connectionId?: string | null,
  localGitOptions?: LocalGitExecOptions
) {
  return (suffix: '' | `/${string}`) =>
    glabExecFileAsync(
      [
        'api',
        ...glabHostnameArgs(projectRef, connectionId),
        `projects/${encodedProject(projectRef.path)}${suffix}`
      ],
      glabRepoExecOptions(repoPath, connectionId, localGitOptions)
    )
}

export function gitLabProjectWriter(
  repoPath: string,
  projectRef: ProjectRef,
  connectionId: string | null | undefined,
  localGitOptions: LocalGitExecOptions
) {
  return (method: 'POST' | 'PUT', suffix: `/${string}`, ...fields: string[]) =>
    glabExecFileAsync(
      [
        'api',
        ...glabHostnameArgs(projectRef, connectionId),
        '-X',
        method,
        `projects/${encodedProject(projectRef.path)}${suffix}`,
        ...fields.flatMap((field) => ['-f', field])
      ],
      glabRepoExecOptions(repoPath, connectionId, localGitOptions)
    )
}
