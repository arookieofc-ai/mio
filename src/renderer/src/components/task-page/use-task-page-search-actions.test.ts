// @vitest-environment happy-dom
import { act, cleanup, renderHook } from '@testing-library/react'
import { useRef, useState } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import type {
  TaskResumeState,
  TaskViewPresetId
} from '../../../../shared/ui-chrome/ui-chrome-types'
import { useTaskPageGitHubSearchPagination } from './github/listing/use-task-page-github-search-pagination'
import type { TaskPageGitHubQuietRefreshModel } from './github/refresh/use-task-page-github-quiet-refresh'
import { useTaskPageSearchActions } from './use-task-page-search-actions'

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

function renderSearch(query: string) {
  vi.useFakeTimers()
  const resume: TaskResumeState = {}
  const setTaskResumeState = (update: Partial<TaskResumeState>): void => {
    Object.assign(resume, update)
  }
  const hook = renderHook(() => {
    const [taskSearchInput, setTaskSearchInput] = useState(query)
    const [appliedTaskSearch, setAppliedTaskSearch] = useState('is:pr is:open')
    const [activeTaskPreset, setActiveTaskPreset] = useState<TaskViewPresetId | null>(null)
    const githubSearchPersistReadyRef = useRef(false)
    const searchModel = {
      taskSearchInput,
      setTaskSearchInput,
      appliedTaskSearch,
      setAppliedTaskSearch,
      activeTaskPreset,
      setActiveTaskPreset,
      activeGithubTaskKind: 'prs',
      githubSearchPersistReadyRef,
      taskResumeApplied: true,
      setTaskResumeState,
      setTasksFiltering: () => {},
      setTaskRefreshNonce: () => {}
    }
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the hooks only use these fields when the test exercises searches without loading more pages.
    const model = searchModel as unknown as TaskPageGitHubQuietRefreshModel
    useTaskPageGitHubSearchPagination(model)
    return useTaskPageSearchActions(model)
  })
  return { ...hook, resume }
}

it('leaves an ordinary unsubmitted draft out of the resume state', () => {
  const { result, resume, unmount } = renderSearch('is:pr author:example')

  act(() => result.current.handleApplyTaskSearch())
  act(() => result.current.setTaskSearchInput('is:pr author:example regression'))
  unmount()

  expect(resume.githubItemsQuery).toBe('is:pr author:example')
})

it('resumes the draft from a filter click when leaving before idle', () => {
  const { result, resume, unmount } = renderSearch('is:pr is:open author:example')

  act(() => result.current.handleApplyTaskSearch())
  act(() => result.current.setTaskSearchInput('is:pr is:open author:example regression'))
  act(() => result.current.applyPRFilterChange({ authors: [] }))
  expect(result.current.appliedTaskSearch).toBe('is:pr is:open')
  act(() => result.current.setTaskSearchInput('is:pr is:open another draft'))
  unmount()

  expect(resume.githubItemsQuery).toBe('is:pr is:open regression')
  expect(resume.githubItemsPreset).toBeNull()
})
