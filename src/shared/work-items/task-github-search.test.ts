import { describe, expect, it } from 'vitest'
import { getGitHubLandingQuery, scopeGitHubTaskSearch } from './task-github-search'
import { parseTaskQuery } from './task-query'

describe('getGitHubLandingQuery', () => {
  it('opens the saved last tab before the default, which falls back to PRs', () => {
    expect(getGitHubLandingQuery(undefined, 'all')).toBe('is:pr is:open')
    expect(getGitHubLandingQuery({ githubItemsPreset: 'issues' }, 'all')).toBe('is:issue is:open')
    // A saved legacy mixed view kept opening Issues.
    expect(getGitHubLandingQuery({ githubItemsPreset: 'all' }, 'prs')).toBe('is:issue is:open')
    expect(
      getGitHubLandingQuery({ githubItemsPreset: null, githubItemsQuery: ' bug ' }, 'all')
    ).toBe('bug')
  })
})

describe('scopeGitHubTaskSearch', () => {
  it('treats GitHub type:pr and type:issue as the same scope as is:pr and is:issue', () => {
    expect(parseTaskQuery(scopeGitHubTaskSearch('type:pr fix', 'issues'))).toEqual(
      parseTaskQuery(scopeGitHubTaskSearch('is:pr fix', 'issues'))
    )
    expect(parseTaskQuery(scopeGitHubTaskSearch('type:issue bug', 'prs'))).toEqual(
      parseTaskQuery(scopeGitHubTaskSearch('is:issue bug', 'prs'))
    )
    expect(scopeGitHubTaskSearch('type:Bug crash', 'prs')).toBe('is:pr type:Bug crash')
  })
})
