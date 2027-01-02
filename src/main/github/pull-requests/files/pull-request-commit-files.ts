import { z } from 'zod'
import type {
  GitHubPRCommitFiles,
  GitHubPRFile
} from '../../../../shared/github/pull-requests/pull-request-types'
import type { GitHubRepositoryIdentity } from '../../../../shared/github/repositories/repository-identity'
import { githubRepoIdentityKey } from '../../../../shared/github/repositories/repository-identity-key'
import { PullRequestFileContents } from '../../../../shared/rpc-contract/github/github-pull-request-params'
import { FullGitObjectId } from '../../../../shared/rpc-contract/source-control/git-core-params'
import { lazyZodObject } from '../../../../shared/schema/lazy-zod-schema'
import {
  ghExecFileAsync,
  type GhExecOptions
} from '../../../git/command-runner/hosted-cli/gh-exec-file'
import { parseGitHubRestResponse } from '../../api/github-rest-revalidation'
import { noteRepositoryRateLimitSpend, repositoryRateLimitGuard } from '../../api/rate-limit'
import { acquire, release } from '../../execution/github-operation-slots'
import { resolveGitHubRepoExecution } from '../../repositories/github-api-repository'
import { isValidGitHubApiRepository } from '../../repositories/github-api-repository-validation'
import {
  type LocalGitExecOptions,
  withGitHubRepoExecution
} from '../../repositories/github-repository-identity'

const MAX_MEMBERSHIP_PAGES = 10
const MAX_FILE_PAGES = 3
const PAGE_SIZE = 100
const unavailable = (): GitHubPRCommitFiles => ({ status: 'unavailable', files: [] })

const membershipQuery = `query($owner: String!, $repo: String!, $number: Int!, $after: String) {
  repository(owner: $owner, name: $repo) {
    nameWithOwner
    pullRequest(number: $number) {
      number headRepository { name owner { login } }
      commits(first: 100, after: $after) {
        nodes { commit { oid } }
        pageInfo { hasNextPage endCursor }
      }
    }
  }
}`

const membershipSchema = lazyZodObject(() => ({
  errors: z.array(z.unknown()).max(0).optional(),
  data: z.object({
    repository: z.object({
      nameWithOwner: z.string(),
      pullRequest: z.object({
        number: z.number(),
        headRepository: z
          .object({ name: z.string(), owner: z.object({ login: z.string() }) })
          .nullable(),
        commits: z.object({
          nodes: z.array(z.object({ commit: z.object({ oid: FullGitObjectId }) })),
          pageInfo: z.object({ hasNextPage: z.boolean(), endCursor: z.string().nullable() })
        })
      })
    })
  })
}))

const filePageSchema = lazyZodObject(() => ({
  sha: FullGitObjectId,
  parents: z.array(FullGitObjectId),
  files: z
    .array(
      z.object({
        filename: z.string().min(1),
        previous_filename: z.string().min(1).nullish(),
        status: PullRequestFileContents.shape.status,
        additions: z.number().int().nonnegative(),
        deletions: z.number().int().nonnegative()
      })
    )
    .max(PAGE_SIZE)
}))

async function locateCommit(
  base: GitHubRepositoryIdentity,
  number: number,
  oid: string,
  options: GhExecOptions
): Promise<GitHubRepositoryIdentity[]> {
  let after: string | null = null
  for (let page = 0; page < MAX_MEMBERSHIP_PAGES; page++) {
    options.signal?.throwIfAborted()
    if (repositoryRateLimitGuard(base, 'graphql', options).blocked) {
      break
    }
    noteRepositoryRateLimitSpend(base, 'graphql', 1, options)
    const { stdout } = await ghExecFileAsync(
      [
        'api',
        'graphql',
        '-f',
        `query=${membershipQuery}`,
        '-f',
        `owner=${base.owner}`,
        '-f',
        `repo=${base.repo}`,
        '-F',
        `number=${number}`,
        ...(after ? ['-f', `after=${after}`] : [])
      ],
      options
    )
    const { repository } = membershipSchema.parse(JSON.parse(stdout)).data
    const pr = repository.pullRequest
    if (
      repository.nameWithOwner.toLowerCase() !== `${base.owner}/${base.repo}`.toLowerCase() ||
      pr.number !== number
    ) {
      break
    }
    if (pr.commits.nodes.some(({ commit }) => commit.oid.toLowerCase() === oid)) {
      const head = pr.headRepository
      const fork = head && { host: base.host, owner: head.owner.login, repo: head.name }
      return isValidGitHubApiRepository(fork) &&
        githubRepoIdentityKey(fork) !== githubRepoIdentityKey(base)
        ? [base, fork]
        : [base]
    }
    const next = pr.commits.pageInfo
    if (!next.hasNextPage || !next.endCursor || next.endCursor === after) {
      break
    }
    after = next.endCursor
  }
  return []
}

// Drop patches inside gh so the runtime and renderer only retain file metadata.
const filePageProjection =
  '{sha, parents: (.parents | map(.sha)), files: (.files | map({filename, previous_filename, status, additions, deletions}))}'

async function readCommitFiles(
  contentRepo: GitHubRepositoryIdentity,
  oid: string,
  options: GhExecOptions
): Promise<GitHubPRCommitFiles> {
  const files: GitHubPRFile[] = []
  const paths = new Set<string>()
  let parentOid: string | null | undefined
  try {
    for (let page = 1; page <= MAX_FILE_PAGES; page++) {
      options.signal?.throwIfAborted()
      if (repositoryRateLimitGuard(contentRepo, 'core', options).blocked) {
        break
      }
      noteRepositoryRateLimitSpend(contentRepo, 'core', 1, options)
      const { stdout } = await ghExecFileAsync(
        [
          'api',
          `repos/${contentRepo.owner}/${contentRepo.repo}/commits/${oid}?per_page=${PAGE_SIZE}&page=${page}`,
          '--include',
          '--jq',
          filePageProjection
        ],
        options
      )
      const response = parseGitHubRestResponse(stdout)
      if (response?.status !== 200) {
        break
      }
      const data = filePageSchema.parse(JSON.parse(response.body))
      const firstParent = data.parents[0]?.toLowerCase() ?? null
      if (
        data.sha.toLowerCase() !== oid ||
        (parentOid !== undefined && parentOid !== firstParent)
      ) {
        break
      }
      for (const file of data.files) {
        if (
          paths.has(file.filename) ||
          (!firstParent && file.status !== 'added') ||
          ((file.status === 'renamed' || file.status === 'copied') && !file.previous_filename)
        ) {
          throw new Error('Inconsistent GitHub commit file list')
        }
        paths.add(file.filename)
        files.push({
          path: file.filename,
          oldPath: file.previous_filename ?? undefined,
          status: file.status,
          additions: file.additions,
          deletions: file.deletions,
          isBinary: false
        })
      }
      parentOid = firstParent
      if (!response.hasNextPage) {
        return { status: 'ready', parentOid, contentRepo, files }
      }
    }
  } catch {
    options.signal?.throwIfAborted()
  }
  return parentOid === undefined
    ? unavailable()
    : { status: 'truncated', parentOid, contentRepo, files }
}

export async function getPRCommitFiles(args: {
  repoPath: string
  prRepo: GitHubRepositoryIdentity & { host: string }
  prNumber: number
  commitOid: string
  connectionId?: string | null
  localGitOptions?: LocalGitExecOptions
  signal?: AbortSignal
}): Promise<GitHubPRCommitFiles> {
  const { repoPath, prRepo, prNumber, connectionId, localGitOptions = {}, signal } = args
  signal?.throwIfAborted()
  if (
    !prRepo?.host?.trim() ||
    !Number.isSafeInteger(prNumber) ||
    prNumber < 1 ||
    !FullGitObjectId.safeParse(args.commitOid).success
  ) {
    return unavailable()
  }
  const oid = args.commitOid.toLowerCase()
  return withGitHubRepoExecution(repoPath, connectionId, localGitOptions, async () => {
    await acquire(signal)
    try {
      const { ownerRepo, ghOptions } = await resolveGitHubRepoExecution(
        repoPath,
        prRepo,
        connectionId,
        localGitOptions
      )
      if (!ownerRepo?.host) {
        return unavailable()
      }
      const options = { ...ghOptions, signal, maxBuffer: 1024 * 1024 }
      const candidates = await locateCommit(ownerRepo, prNumber, oid, options)
      for (const repo of candidates) {
        const result = await readCommitFiles(repo, oid, options)
        if (result.status !== 'unavailable') {
          return result
        }
      }
      return unavailable()
    } catch {
      signal?.throwIfAborted()
      return unavailable()
    } finally {
      release()
    }
  })
}
