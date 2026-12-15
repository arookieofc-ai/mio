import { BoundedMap } from '../../../../shared/collections/bounded-map'
import {
  withGitHubRepoExecution,
  ghRepoExecOptions,
  githubRepoContext,
  type LocalGitExecOptions
} from '../../repositories/github-repository-identity'
import type {
  GitHubPRFile,
  GitHubPRFileContents
} from '../../../../shared/github/pull-requests/pull-request-types'
import { withGitHubOperationSlot } from '../../execution/github-operation-slots'
import { ghExecFileAsync } from '../../../git/command-runner/hosted-cli/gh-exec-file'

import { githubHostExecOptions } from '../../repositories/github-repository-host'
import { resolveGitHubRepoExecution } from '../../repositories/github-api-repository'
import type { GitHubRepositoryIdentity as GitHubApiRepository } from '../../../../shared/github/repositories/repository-identity'
import { isMaxBufferOverflowError } from '../../../git/command-runner/process-capture/max-buffer-overflow'
import { extractExecError } from '../../../git/command-runner/process-capture/exec-error'
import { noteRepositoryRateLimitSpend, repositoryRateLimitGuard } from '../../api/rate-limit'
import { assertRateLimitBudget } from '../../client/lookup/pr-lookup-rate-limit'
import { isGitObjectId } from '../../client/lookup/rest-stack-metadata-validation'
import { codeHostFailureText } from '../../../../shared/source-control/code-host-failure-copy'

const GITHUB_RAW_CONTENT_MAX_BUFFER_BYTES = 8 * 1024 * 1024

class GitHubFileContentUnavailableError extends Error {}

type FileContent = { content: string; isBinary: boolean; tooLarge?: boolean }
const absentSide: FileContent = { content: '', isBinary: false }
const mergeBaseByCommits = new BoundedMap<string, Promise<string>>({ maxEntries: 128 })

function encodeGitHubContentPath(path: string): string {
  return path.split('/').map(encodeURIComponent).join('/')
}

async function fetchContentAtRef(args: {
  repoPath: string
  connectionId?: string | null
  localGitOptions?: LocalGitExecOptions
  ownerRepo: GitHubApiRepository
  path: string
  ref: string
}): Promise<FileContent> {
  const ghOptions = {
    ...ghRepoExecOptions(githubRepoContext(args.repoPath, args.connectionId, args.localGitOptions)),
    ...githubHostExecOptions(args.ownerRepo),
    maxBuffer: GITHUB_RAW_CONTENT_MAX_BUFFER_BYTES
  }
  if (repositoryRateLimitGuard(args.ownerRepo, 'core', ghOptions).blocked) {
    throw new GitHubFileContentUnavailableError(codeHostFailureText('github.rateLimited'))
  }
  try {
    noteRepositoryRateLimitSpend(args.ownerRepo, 'core', 1, ghOptions)
    const { stdout } = await ghExecFileAsync(
      [
        'api',
        '--cache',
        '300s',
        '-H',
        'Accept: application/vnd.github.raw',
        `repos/${args.ownerRepo.owner}/${args.ownerRepo.repo}/contents/${encodeGitHubContentPath(args.path)}?ref=${encodeURIComponent(args.ref)}`
      ],
      ghOptions
    )
    const sample = stdout.slice(0, 2048)
    if (sample.includes('\u0000')) {
      return { content: '', isBinary: true }
    }
    return { content: stdout, isBinary: false }
  } catch (error) {
    if (isMaxBufferOverflowError(error)) {
      return { content: '', isBinary: false, tooLarge: true }
    }
    const detail = extractExecError(error).stderr.trim()
    throw new GitHubFileContentUnavailableError(
      `Could not read ${args.path} at ${args.ref} from GitHub.${detail ? ` ${detail}` : ''}`,
      { cause: error }
    )
  }
}

type PRCommitRange = {
  repoPath: string
  connectionId?: string | null
  localGitOptions?: LocalGitExecOptions
  ownerRepo: GitHubApiRepository
  baseSha: string
  headSha: string
}

async function fetchMergeBase(args: PRCommitRange): Promise<string> {
  const { ownerRepo } = args
  const ghOptions = {
    ...ghRepoExecOptions(githubRepoContext(args.repoPath, args.connectionId, args.localGitOptions)),
    ...githubHostExecOptions(ownerRepo)
  }
  await assertRateLimitBudget('core', ownerRepo, ghOptions)
  noteRepositoryRateLimitSpend(ownerRepo, 'core', 1, ghOptions)
  const { stdout } = await ghExecFileAsync(
    [
      'api',
      // GitHub lists changed files only on page one; the merge base is on every page.
      `repos/${ownerRepo.owner}/${ownerRepo.repo}/compare/${encodeURIComponent(args.baseSha)}...${encodeURIComponent(args.headSha)}?per_page=1&page=2`,
      '--jq',
      '.merge_base_commit.sha'
    ],
    ghOptions
  )
  const mergeBase = stdout.trim()
  if (!isGitObjectId(mergeBase)) {
    throw new Error('GitHub did not return the commit this pull request started from.')
  }
  return mergeBase
}

/** The PR's `baseSha` is the base branch tip; diffing from it shows newer base commits as reverted. */
function resolveMergeBase(args: PRCommitRange): Promise<string> {
  const { host, owner, repo } = args.ownerRepo
  const key = JSON.stringify([host, owner, repo, args.baseSha, args.headSha])
  const known = mergeBaseByCommits.get(key)
  if (known) {
    return known
  }
  const request = fetchMergeBase(args).catch((error) => {
    mergeBaseByCommits.delete(key)
    throw error
  })
  mergeBaseByCommits.set(key, request)
  return request
}

export async function getPRFileContents(args: {
  repoPath: string
  connectionId?: string | null
  localGitOptions?: LocalGitExecOptions
  prRepo?: GitHubApiRepository | null
  prNumber: number
  path: string
  oldPath?: string
  status: GitHubPRFile['status']
  headSha: string
  baseSha: string
}): Promise<GitHubPRFileContents> {
  return withGitHubRepoExecution(
    args.repoPath,
    args.connectionId,
    args.localGitOptions ?? {},
    async () => {
      const { ownerRepo } = await resolveGitHubRepoExecution(
        args.repoPath,
        args.prRepo,
        args.connectionId,
        args.localGitOptions
      )
      if (!ownerRepo) {
        throw new GitHubFileContentUnavailableError(codeHostFailureText('github.repoUnresolved'))
      }

      return withGitHubOperationSlot(async () => {
        const needsOriginal = args.status !== 'added'
        const needsModified = args.status !== 'removed'
        const originalPath = args.oldPath ?? args.path
        // Hold the slot until both reads finish, even when one side fails.
        const [original, modified] = await Promise.allSettled([
          needsOriginal
            ? resolveMergeBase({ ...args, ownerRepo }).then((ref) =>
                fetchContentAtRef({
                  repoPath: args.repoPath,
                  connectionId: args.connectionId,
                  localGitOptions: args.localGitOptions,
                  ownerRepo,
                  path: originalPath,
                  ref
                })
              )
            : absentSide,
          needsModified
            ? fetchContentAtRef({
                repoPath: args.repoPath,
                connectionId: args.connectionId,
                localGitOptions: args.localGitOptions,
                ownerRepo,
                path: args.path,
                ref: args.headSha
              })
            : absentSide
        ])
        if (original.status === 'rejected') {
          throw original.reason
        }
        if (modified.status === 'rejected') {
          throw modified.reason
        }
        return {
          original: original.value.content,
          modified: modified.value.content,
          originalIsBinary: original.value.isBinary,
          modifiedIsBinary: modified.value.isBinary,
          originalTooLarge: original.value.tooLarge,
          modifiedTooLarge: modified.value.tooLarge
        }
      })
    }
  )
}
