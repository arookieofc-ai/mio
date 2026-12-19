import { describe, expect, it } from 'vitest'
import {
  matchesGitHubWorkItemTarget,
  resolveGitHubWorkItemTarget
} from '../../../../shared/github/work-items/work-item-target'
import { mapIssueWorkItem } from './work-item'

const issue = {
  number: 5,
  title: 't',
  state: 'open',
  html_url: 'https://github.example.com/o/r/issues/5'
}

describe('mapIssueWorkItem', () => {
  it('addresses a GHES issue through the API host that read it', () => {
    const item = mapIssueWorkItem(issue, { host: 'git.example.com', owner: 'o', repo: 'r' })
    const target = resolveGitHubWorkItemTarget(item)
    expect(target?.repository).toEqual({ host: 'git.example.com', owner: 'o', repo: 'r' })
    expect(target && matchesGitHubWorkItemTarget(item, target)).toBe(true)
  })

  it('leaves dotcom and host-less reads addressed by their URL', () => {
    expect(mapIssueWorkItem(issue, { host: 'github.com', owner: 'o', repo: 'r' }).apiHost).toBe(
      undefined
    )
    expect(mapIssueWorkItem(issue, { owner: 'o', repo: 'r' }).apiHost).toBe(undefined)
  })

  it('reads open blockers from REST and GraphQL summaries and treats a missing summary as unblocked', () => {
    expect(
      mapIssueWorkItem({ ...issue, issue_dependencies_summary: { blocked_by: 2 } })
    ).toMatchObject({ openBlockerCount: 2 })
    expect(
      mapIssueWorkItem({ ...issue, issueDependenciesSummary: { blockedBy: 1 } })
    ).toMatchObject({ openBlockerCount: 1 })
    expect(mapIssueWorkItem(issue)).not.toHaveProperty('openBlockerCount')
    expect(
      mapIssueWorkItem({ ...issue, issue_dependencies_summary: { blocked_by: 0 } })
    ).not.toHaveProperty('openBlockerCount')
  })
})
