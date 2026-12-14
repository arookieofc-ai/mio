// @vitest-environment happy-dom

import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { GitLabWorkItem, GitLabWorkItemDetails } from '../../../../shared/gitlab/gitlab-types'
import GitLabItemDialog from './GitLabItemDialog'

const api = vi.hoisted(() => ({
  workItemDetails: vi.fn(),
  mergeMR: vi.fn(),
  closeMR: vi.fn(),
  updateMR: vi.fn(),
  updateMRReviewers: vi.fn(),
  listLabels: vi.fn()
}))
vi.mock('@/runtime/repository-gitlab/gitlab-owner-api', () => ({ gitLabApiFor: () => api }))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

function workItem(number: number, type: GitLabWorkItem['type']): GitLabWorkItem {
  return {
    id: `gitlab-${type}-${number}`,
    type,
    number,
    title: `Item ${number}`,
    state: 'opened',
    url: `https://gitlab.example.test/g/p/-/${type === 'mr' ? 'merge_requests' : 'issues'}/${number}`,
    labels: [],
    updatedAt: '2026-11-01',
    author: null,
    repoId: 'repo-1'
  }
}

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('GitLabItemDialog overview', () => {
  it.each(['issue', 'mr'] as const)(
    'shows the %s description above its comments on open',
    async (type) => {
      const item = workItem(7, type)
      api.workItemDetails.mockResolvedValueOnce({
        item,
        body: 'Provide a PDF download for completed reports.',
        comments: [
          {
            id: 1,
            author: 'alice',
            authorAvatarUrl: '',
            body: 'Verified with a completed report.',
            createdAt: '2026-11-02',
            url: item.url
          }
        ]
      } satisfies GitLabWorkItemDetails)
      render(<GitLabItemDialog item={item} repoPath="/repo" onClose={vi.fn()} />)

      const dialog = screen.getByRole('dialog')
      const description = await screen.findByText('Provide a PDF download for completed reports.')
      const comment = screen.getByText('Verified with a completed report.')
      const content = type === 'mr' ? screen.getByRole('tabpanel') : dialog
      expect(content.contains(description)).toBe(true)
      expect(content.contains(comment)).toBe(true)
      expect(
        description.compareDocumentPosition(comment) & Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy()
    }
  )
})
