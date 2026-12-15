import { afterEach, describe, expect, it, vi } from 'vitest'
import { wslMappedDriveLaunchPaths } from './wsl-mapped-drive-startup'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('WSL mapped-drive launch paths', () => {
  it('keeps project drives when worktree and terminal sources are unreadable', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const store = {
      getRepos: () => [{ path: 'M:\\src\\app' }],
      getFolderWorkspaces: () => [],
      getAllWorktreeMeta: () => {
        throw new Error('unreadable worktrees')
      },
      getWorkspaceSession: () => {
        throw new Error('unreadable tabs')
      }
    }

    expect(wslMappedDriveLaunchPaths(store)).toEqual({
      projects: ['M:\\src\\app'],
      others: []
    })
    expect(warn).toHaveBeenCalledTimes(2)
  })

  it('fails closed when the projects themselves cannot be read', () => {
    const store = {
      getRepos: () => {
        throw new Error('unreadable projects')
      },
      getFolderWorkspaces: () => [],
      getAllWorktreeMeta: () => ({}),
      getWorkspaceSession: () => ({})
    }

    expect(() => wslMappedDriveLaunchPaths(store)).toThrow('unreadable projects')
  })
})
