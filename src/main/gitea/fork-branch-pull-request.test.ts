import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { getGiteaPullRequestForBranchOrThrow } from './client'
import { _resetGiteaPullRequestScanCache } from './pull-request-scan-cache'
import type * as RepositoryRef from './repository-ref'

const { getReviewBranchSource } = vi.hoisted(() => ({ getReviewBranchSource: vi.fn() }))

vi.mock('../github/client/lookup/tracked-upstream-branch', () => ({ getReviewBranchSource }))
vi.mock('./repository-ref', async (importOriginal) => ({
  ...(await importOriginal<typeof RepositoryRef>()),
  getGiteaRepoRef: async () => ({
    owner: 'team',
    repo: 'repo',
    apiBaseUrl: 'https://gitea.example/api/v1'
  })
}))

const review = (number: number, headRepo: string | null, state = 'open') => ({
  number,
  title: 'Review',
  state: state === 'draft' ? 'open' : state === 'merged' ? 'closed' : state,
  merged: state === 'merged',
  draft: state === 'draft',
  html_url: `https://gitea.example/team/repo/pulls/${number}`,
  head: { ref: 'fix', label: 'fix', repo: headRepo === null ? null : { full_name: headRepo } },
  base: { repo: { full_name: 'team/repo' } }
})

function servePulls(...pulls: ReturnType<typeof review>[]): void {
  vi.stubGlobal('fetch', async () => Response.json(pulls))
}

beforeEach(() => {
  vi.stubEnv('MIO_GITEA_API_BASE_URL', 'https://gitea.example/api/v1')
  getReviewBranchSource.mockResolvedValue({ urls: ['https://gitea.example/team/repo.git'] })
})

afterEach(() => {
  _resetGiteaPullRequestScanCache()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

it("ignores a stranger's fork PR with the same branch name", async () => {
  const lookup = () => getGiteaPullRequestForBranchOrThrow('/repo', 'fix', null, null)

  servePulls(review(9, 'stranger/repo'), review(8, null))
  await expect(lookup()).resolves.toBeNull()

  _resetGiteaPullRequestScanCache()
  servePulls(review(9, 'stranger/repo'), review(8, null), review(3, 'team/repo'))
  await expect(lookup()).resolves.toMatchObject({ number: 3 })
})

it('keeps a fork PR that this branch pushes to or that is linked', async () => {
  servePulls(review(9, 'Me/repo'))
  await expect(getGiteaPullRequestForBranchOrThrow('/repo', 'fix', 9)).resolves.toMatchObject({
    number: 9
  })

  getReviewBranchSource.mockResolvedValue({ urls: ['git@gitea.example:me/repo.git'] })
  await expect(getGiteaPullRequestForBranchOrThrow('/repo', 'fix')).resolves.toMatchObject({
    number: 9
  })

  _resetGiteaPullRequestScanCache()
  servePulls(review(8, null))
  await expect(getGiteaPullRequestForBranchOrThrow('/repo', 'fix')).resolves.toMatchObject({
    number: 8
  })
})

it.each([
  ['closed', 'open'],
  ['merged', 'open'],
  ['closed', 'draft']
])('finds the PR behind a newer %s one when it is %s', async (newer, state) => {
  servePulls(review(9, 'team/repo', newer), review(5, 'team/repo', state))
  await expect(getGiteaPullRequestForBranchOrThrow('/repo', 'fix')).resolves.toMatchObject({
    number: 5,
    state
  })
})

it("finds the own open PR behind a stranger's and a newer own closed one", async () => {
  servePulls(review(9, 'stranger/repo'), review(8, 'team/repo', 'closed'), review(5, 'team/repo'))
  await expect(getGiteaPullRequestForBranchOrThrow('/repo', 'fix')).resolves.toMatchObject({
    number: 5
  })
})

it('keeps the linked closed PR ahead of newer open and closed ones', async () => {
  servePulls(
    review(9, 'team/repo'),
    review(7, 'team/repo', 'closed'),
    review(5, 'team/repo', 'closed')
  )
  await expect(getGiteaPullRequestForBranchOrThrow('/repo', 'fix', 5)).resolves.toMatchObject({
    number: 5
  })
})
