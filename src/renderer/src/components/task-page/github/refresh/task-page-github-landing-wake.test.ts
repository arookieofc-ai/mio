import { expect, it } from 'vitest'
import type { Repo } from '../../../../../../shared/repository/repo-types'
import { taskPageGitHubLandingWake } from './task-page-github-landing-wake'

it('consumes one wake per query and repository location, including a change of host', () => {
  const repo: Repo = {
    id: 'repo-a',
    path: '/src/a',
    displayName: 'a',
    badgeColor: 'blue',
    addedAt: 0,
    kind: 'git',
    connectionId: 'box'
  }
  const settledLandingIntentRef: { current: string | null } = { current: null }
  function refresh(selectedRepos: Repo[], query: string, userRefresh = false) {
    const { intent, wake } = taskPageGitHubLandingWake(
      { selectedRepos, settledLandingIntentRef },
      query,
      userRefresh
    )
    settledLandingIntentRef.current = intent
    return wake.wakeWslDistro
  }

  expect(refresh([repo], '')).toBe(true)
  expect(
    refresh([{ ...repo, executionHostId: 'ssh:box', displayName: 'renamed' }], '')
  ).toBeUndefined()
  const other: Repo = { ...repo, executionHostId: 'ssh:other' }
  expect(refresh([other], '')).toBe(true)
  expect(refresh([other], 'is:open')).toBe(true)
  expect(refresh([repo, other], 'is:open')).toBeUndefined()
  expect(refresh([repo, other], 'is:open', true)).toBe(true)
  expect(refresh([repo, other], 'is:open')).toBeUndefined()
})
