import { afterEach, expect, it, vi } from 'vitest'
import type { StateCreator } from 'zustand'
import type { WslMovedProject } from '../../../../shared/wsl-move/wsl-moved-project'
import type { AppState } from '../types'
import { fetchWslMovedProjects } from './wsl-moved-projects-fetch'

const moved: WslMovedProject = {
  kind: 'repo',
  id: 'repo-1',
  displayName: 'repo',
  path: '\\\\wsl.localhost\\Ubuntu\\home\\dev\\repo',
  distro: 'Ubuntu'
}

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('does not let a waiting retry block the next startup moved-project read', async () => {
  const listWslMoved = vi.fn<() => Promise<WslMovedProject[]>>()
  listWslMoved
    .mockRejectedValueOnce(new Error('unreadable'))
    .mockRejectedValueOnce(new Error('unreadable'))
    .mockRejectedValueOnce(new Error('unreadable'))
    .mockResolvedValue([moved])
  const addEventListener = vi.fn()
  const removeEventListener = vi.fn()
  vi.stubGlobal('window', {
    api: { repos: { listWslMoved } },
    addEventListener,
    removeEventListener
  })
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.useFakeTimers()

  const state = {
    wslMovedProjects: [] as readonly WslMovedProject[],
    retainHiddenWslMovedProjects: vi.fn(),
    fetchWslMovedProjects: vi.fn()
  }
  const set = ((update: Partial<AppState> | ((state: AppState) => Partial<AppState>)) => {
    const next = typeof update === 'function' ? update(state as unknown as AppState) : update
    Object.assign(state, next)
  }) as unknown as Parameters<StateCreator<AppState>>[0]
  const get = (() => state) as unknown as Parameters<StateCreator<AppState>>[1]

  const failed = fetchWslMovedProjects(set, get, { beforeSessionRead: true })
  await vi.advanceTimersByTimeAsync(2_000)
  await failed
  expect(addEventListener).toHaveBeenCalledWith('focus', expect.any(Function))

  await fetchWslMovedProjects(set, get, { beforeSessionRead: true })

  expect(state.wslMovedProjects).toEqual([moved])
  expect(removeEventListener).toHaveBeenCalledWith('focus', expect.any(Function))
})
