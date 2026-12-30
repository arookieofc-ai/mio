import {
  isCaseInsensitiveRuntimeRoot,
  isRuntimePathAbsolute,
  normalizeRelativePath,
  normalizeRuntimePathForComparison,
  relativePathInsideRoot
} from '../../shared/file-access/cross-platform-path'
import { getRepoExecutionHostId } from '../../shared/execution-host/execution-host'
import type { Repo } from '../../shared/repository/repo-types'
import { normalizeTypedName, stripWrappingQuotes } from '../../shared/text/typed-name-normalization'
import { getPresentNonBlankRepeatedStringFlag } from '../arguments/flags'
import type { RuntimeClient } from '../runtime/client'
import { RuntimeClientError } from '../runtime/connection/types'
import {
  getCallerFolderWorkspaceKey,
  getCreateFolderWorkspaceKey,
  readFolderWorkspaceRepos
} from './caller-folder-workspace'

type FolderMemberTarget = { repo: string; repoHostId?: string }

type MemberSummary = {
  repo: string
  name: string
  path: string
  relativePath?: string
}

function memberRelativePath(folderPath: string, repo: Repo): string | undefined {
  const raw = relativePathInsideRoot(folderPath, repo.path)
  const normalized = raw ? normalizeRelativePath(raw, folderPath).replace(/\/+$/, '') : ''
  return normalized || undefined
}

function summarizeMember(folderPath: string, repo: Repo): MemberSummary {
  const relativePath = memberRelativePath(folderPath, repo)
  return {
    repo: `id:${repo.id}`,
    name: repo.displayName,
    path: repo.path,
    ...(relativePath ? { relativePath } : {})
  }
}

function formatMemberHint(folderPath: string, repo: Repo): string {
  const relativePath = memberRelativePath(folderPath, repo)
  return relativePath && normalizeTypedName(relativePath) !== normalizeTypedName(repo.displayName)
    ? `${repo.displayName} (${relativePath}, id: ${repo.id})`
    : `${repo.displayName} (${repo.id})`
}

function matchesMemberNameOrPath(folderPath: string, repo: Repo, selector: string): boolean {
  if (normalizeTypedName(repo.displayName) === normalizeTypedName(selector)) {
    return true
  }
  if (isRuntimePathAbsolute(selector)) {
    return (
      normalizeRuntimePathForComparison(repo.path) === normalizeRuntimePathForComparison(selector)
    )
  }
  const relativePath = memberRelativePath(folderPath, repo)
  if (!relativePath) {
    return false
  }
  const normalizedSelectorPath = normalizeRelativePath(
    selector.replace(/^\.[\\/]+/, ''),
    folderPath
  ).replace(/\/+$/, '')
  const foldCase = isCaseInsensitiveRuntimeRoot(folderPath)
  const pathKey = (path: string) => (foldCase ? path.toLowerCase() : path).normalize('NFC')
  return pathKey(relativePath) === pathKey(normalizedSelectorPath)
}

export function selectFolderWorkspaceMemberRepo(
  selectorInput: string,
  folderPath: string,
  folderName: string,
  repos: readonly Repo[]
): Repo {
  const selector = stripWrappingQuotes(selectorInput.trim()).trim()
  const explicitId = selector.startsWith('id:')
  const key = explicitId ? selector.slice(3).trim() : selector
  if (!key) {
    throw new RuntimeClientError('invalid_argument', 'Missing value for --member')
  }
  const matches = repos.filter(
    (repo) => repo.id === key || (!explicitId && matchesMemberNameOrPath(folderPath, repo, key))
  )
  if (matches.length > 1) {
    throw new RuntimeClientError(
      'invalid_argument',
      `Ambiguous --member "${selector}" in folder workspace "${folderName}". Use an explicit repository id.`,
      {
        knownMembers: matches.map((repo) => summarizeMember(folderPath, repo)),
        nextSteps: matches.map((repo) => `Use --member id:${repo.id} for ${repo.displayName}.`)
      }
    )
  }
  const match = matches[0]
  if (!match) {
    throw new RuntimeClientError(
      'invalid_argument',
      `Unknown --member "${selector}" in folder workspace "${folderName}". Available Git repositories: ${repos.map((repo) => formatMemberHint(folderPath, repo)).join(', ')}.`,
      { knownMembers: repos.map((repo) => summarizeMember(folderPath, repo)) }
    )
  }
  return match
}

// Mio has no multi-checkout task-folder runtime; select the one ordinary repository checkout to create.
export async function resolveFolderWorkspaceMemberTarget(
  flags: Map<string, string | boolean>,
  client: RuntimeClient,
  resolvedParentWorkspace: string | undefined
): Promise<FolderMemberTarget | undefined> {
  const selectors = getPresentNonBlankRepeatedStringFlag(flags, 'member')
  if (selectors.length === 0) {
    return undefined
  }
  if (selectors.length > 1) {
    throw new RuntimeClientError(
      'invalid_argument',
      'Mio cannot create one checkout spanning several repositories yet. Pass one --member, or repeat worktree create once per repository; no checkout was created.'
    )
  }
  const folderKey =
    getCreateFolderWorkspaceKey(flags, client, resolvedParentWorkspace) ??
    (!client.isRemote && flags.get('no-parent') === true
      ? getCallerFolderWorkspaceKey()
      : undefined)
  if (!folderKey) {
    throw new RuntimeClientError(
      'invalid_argument',
      '--member currently selects a Git repository under the enclosing or explicitly parented folder workspace. Use --repo for a project or standalone repository.'
    )
  }
  const read = await readFolderWorkspaceRepos(client, folderKey).catch((error: unknown) => {
    if (error instanceof RuntimeClientError && error.code === 'method_not_found') {
      throw new RuntimeClientError(
        'incompatible_runtime',
        'This Mio server does not support folder workspace member selection yet. Update Mio on the server and try again.'
      )
    }
    throw error
  })
  if (!read) {
    throw new RuntimeClientError(
      'invalid_argument',
      `Folder workspace not found for --member: ${folderKey}`
    )
  }
  if (read.repos.length === 0) {
    throw new RuntimeClientError(
      'invalid_argument',
      `Folder workspace "${read.folderWorkspace.name}" has no registered Git repositories for --member. Add one with mio repo add --path <repository path>.`
    )
  }
  const repo = selectFolderWorkspaceMemberRepo(
    selectors[0],
    read.folderWorkspace.folderPath,
    read.folderWorkspace.name,
    read.repos
  )
  return { repo: `id:${repo.id}`, repoHostId: getRepoExecutionHostId(repo) }
}
