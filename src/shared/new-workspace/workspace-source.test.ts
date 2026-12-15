import { describe, expect, it } from 'vitest'
import { getWorkspaceSourceName, getWorkspaceSourceProvider } from './workspace-source'

describe('getWorkspaceSourceProvider', () => {
  it('classifies a Jira URL by the canonical parser when provider metadata is missing', () => {
    expect(
      getWorkspaceSourceProvider({
        type: 'issue',
        number: 0,
        title: 'Fix login',
        url: 'https://jira.internal.example.com/browse/MY_PROJ-42'
      })
    ).toBe('jira')
  })
})

describe('getWorkspaceSourceName', () => {
  it('falls back to the work item identity when the title has no ASCII text', () => {
    expect(
      getWorkspaceSourceName({
        provider: 'github',
        type: 'issue',
        number: 18,
        title: 'Исправить баг',
        url: 'https://github.com/acme/repo/issues/18'
      })
    ).toEqual({
      displayName: 'Исправить баг',
      seedName: 'issue-18'
    })
  })
})
