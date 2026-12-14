import { describe, expect, it } from 'vitest'
import { getWorkspaceSourceProvider } from './workspace-source'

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
