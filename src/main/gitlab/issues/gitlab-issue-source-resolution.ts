import { listCachedRemoteNames, shouldProbeGitRemote } from '../../git/remotes/remote-name-listing'
import type { IssueSourcePreference } from '../../../shared/repository/repo-types'
import { readLocalGitConfigSignature } from '../../github/repositories/local-git-config-signature'
import { getProjectRefForRemoteWithSignature } from '../projects/gitlab-project-ref-resolution'
import { getGlabKnownHosts, type LocalGitExecOptions } from '../projects/gitlab-known-host-probe'
import type { ProjectRef } from '../projects/project-ref-parser'

function projectRemoteLookup(
  repoPath: string,
  knownHosts: readonly string[] | undefined,
  connectionId: string | null | undefined,
  localGitOptions: LocalGitExecOptions
) {
  const signature = readLocalGitConfigSignature({ repoPath, connectionId, ...localGitOptions })
  return (name: string) =>
    getProjectRefForRemoteWithSignature(
      signature,
      repoPath,
      name,
      knownHosts,
      connectionId,
      localGitOptions
    )
}

export async function getIssueProjectRef(
  repoPath: string,
  knownHosts?: readonly string[],
  connectionId?: string | null,
  localGitOptions: LocalGitExecOptions = {}
): Promise<ProjectRef | null> {
  const remote = projectRemoteLookup(repoPath, knownHosts, connectionId, localGitOptions)
  const originPromise = remote('origin')
  if (await shouldProbeGitRemote(repoPath, 'upstream', connectionId, localGitOptions)) {
    const upstream = await remote('upstream')
    if (upstream) {
      return upstream
    }
  }
  const origin = await originPromise
  if (origin) {
    return origin
  }
  // Match glab project inference even when remotes use nonstandard names.
  const remotes = await listCachedRemoteNames(repoPath, connectionId, localGitOptions)
  const otherRemotes = (remotes ?? []).filter((name) => name !== 'origin' && name !== 'upstream')
  // glab prioritizes a remote named gitlab.
  otherRemotes.sort((a, b) => Number(b === 'gitlab') - Number(a === 'gitlab'))
  for (const remoteName of otherRemotes) {
    const projectRef = await remote(remoteName)
    if (projectRef) {
      return projectRef
    }
  }
  return null
}

export type ResolvedIssueSource = {
  source: ProjectRef | null
  /** True when explicit upstream is gone and resolver fell back to origin. */
  fellBack: boolean
}

export async function resolveIssueSource(
  repoPath: string,
  preference: IssueSourcePreference | undefined,
  knownHosts?: readonly string[],
  connectionId?: string | null,
  localGitOptions: LocalGitExecOptions = {}
): Promise<ResolvedIssueSource> {
  if (preference !== 'upstream' && preference !== 'origin') {
    return {
      source: await getIssueProjectRef(repoPath, knownHosts, connectionId, localGitOptions),
      fellBack: false
    }
  }
  const remote = projectRemoteLookup(repoPath, knownHosts, connectionId, localGitOptions)
  if (preference === 'upstream') {
    const upstream = await remote('upstream')
    if (upstream) {
      return { source: upstream, fellBack: false }
    }
  }
  const origin = await remote('origin')
  return { source: origin, fellBack: preference === 'upstream' && origin !== null }
}

export async function resolvePreferredProject(
  repoPath: string,
  preference: IssueSourcePreference | undefined,
  connectionId: string | null | undefined,
  localGitOptions: LocalGitExecOptions
): Promise<ProjectRef | null> {
  const knownHosts = await getGlabKnownHosts(connectionId, localGitOptions)
  const { source } = await resolveIssueSource(
    repoPath,
    preference,
    knownHosts,
    connectionId,
    localGitOptions
  )
  return source
}
