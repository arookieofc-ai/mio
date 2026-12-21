// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it } from 'vitest'
import { useAppStore } from '@/store/index'
import { applyWorktreeNavViewEntry } from '@/lib/workspace/activation/worktree-nav-view-history-replay'
import { setWorktreeNavViewActivator } from '@/store/slices/ui/workspace-navigation-history'
import type { GitHubWorkItem } from '../../../../shared/github/work-items/work-item-types'
import type { GitLabWorkItem } from '../../../../shared/gitlab/gitlab-types'

const initial = useAppStore.getState()

const sampleGitHubItem: GitHubWorkItem = {
  id: 'gh-pr-42',
  type: 'pr',
  number: 42,
  title: 'Fix sync race',
  state: 'open',
  url: 'https://github.com/org/repo/pull/42',
  labels: [],
  updatedAt: '2026-12-21T08:00:00.000Z',
  author: 'alice',
  repoId: 'repo-1'
}

const sampleGitLabItem: GitLabWorkItem = {
  id: 'gl-mr-7',
  type: 'mr',
  number: 7,
  title: 'Add webhook guard',
  state: 'opened',
  url: 'https://gitlab.com/group/proj/-/merge_requests/7',
  labels: [],
  updatedAt: '2026-12-21T08:00:00.000Z',
  author: 'bob',
  repoId: 'repo-2'
}

beforeEach(() => {
  useAppStore.setState(initial, true)
  setWorktreeNavViewActivator(applyWorktreeNavViewEntry)
})

afterEach(() => {
  setWorktreeNavViewActivator(null)
  useAppStore.setState(initial, true)
})

it('returns directly to agenda without inserting tasks when exiting a GitHub detail opened from agenda', () => {
  const store = useAppStore.getState()
  store.openAgendaPage()
  expect(useAppStore.getState().activeView).toBe('agenda')

  useAppStore.getState().openTaskPage({
    taskSource: 'github',
    preselectedRepoId: sampleGitHubItem.repoId,
    returnToView: 'agenda',
    openGitHubWorkItem: sampleGitHubItem
  })

  expect(useAppStore.getState().activeView).toBe('tasks')
  expect(useAppStore.getState().worktreeNavHistory).not.toContain('tasks')

  useAppStore.getState().goBackWorktree()

  expect(useAppStore.getState().activeView).toBe('agenda')
  expect(useAppStore.getState().githubTaskDrawerWorkItem).toBeNull()
  expect(useAppStore.getState().taskPageData.openGitHubWorkItem).toBeUndefined()
  expect(useAppStore.getState().taskPageData.returnToView).toBeUndefined()
})

it('returns directly to agenda when exiting a GitLab detail opened from agenda even if history started empty', () => {
  // Simulate restoring activeView: 'agenda' at startup before any recordViewVisit call.
  useAppStore.setState({
    activeView: 'agenda',
    worktreeNavHistory: [],
    worktreeNavHistoryIndex: -1
  })

  useAppStore.getState().openTaskPage({
    taskSource: 'gitlab',
    preselectedRepoId: sampleGitLabItem.repoId,
    returnToView: 'agenda',
    openGitLabWorkItem: sampleGitLabItem
  })

  expect(useAppStore.getState().activeView).toBe('tasks')
  useAppStore.getState().goBackWorktree()

  expect(useAppStore.getState().activeView).toBe('agenda')
  expect(useAppStore.getState().taskPageData.openGitLabWorkItem).toBeUndefined()
})
