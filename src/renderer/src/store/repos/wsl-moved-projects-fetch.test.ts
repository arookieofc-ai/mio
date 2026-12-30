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

  const state: Pick<
    AppState,
    'wslMovedProjects' | 'retainHiddenWslMovedProjects' | 'fetchWslMovedProjects'
  > = {
    wslMovedProjects: [],
    retainHiddenWslMovedProjects: vi.fn(),
    fetchWslMovedProjects: vi.fn()
  }
  const set: Parameters<StateCreator<AppState>>[0] = (update) => {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the helper only reads these fixture fields.
    const next = typeof update === 'function' ? update(state as unknown as AppState) : update
    Object.assign(state, next)
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: this fixture supplies every state field the helper reads.
  const get: Parameters<StateCreator<AppState>>[1] = () => state as unknown as AppState

  const failed = fetchWslMovedProjects(set, get, { beforeSessionRead: true })
  await vi.advanceTimersByTimeAsync(2_000)
  await failed
  expect(addEventListener).toHaveBeenCalledWith('focus', expect.any(Function))

  await fetchWslMovedProjects(set, get, { beforeSessionRead: true })

  expect(state.wslMovedProjects).toEqual([moved])
  expect(removeEventListener).toHaveBeenCalledWith('focus', expect.any(Function))
})
