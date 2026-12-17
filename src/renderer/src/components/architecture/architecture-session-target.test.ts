import { describe, expect, it } from 'vitest'
import {
  nestedExcludePathsForScan,
  resolveSessionArchitectureTarget,
  type ArchitectureCandidateWorktree
} from './architecture-session-target'

const activeRepo: ArchitectureCandidateWorktree = {
  id: 'repo:feat',
  path: 'D:/code/orca',
  hostId: 'local',
  displayName: 'feat/workbench-pipeline-wip',
  isFolder: false
}

const mainWorktree: ArchitectureCandidateWorktree = {
  id: 'repo:main',
  path: 'C:/Users/ergr1/orca/workspaces/orca/main',
  hostId: 'local',
  displayName: 'main',
  isFolder: false
}

const nestedWorktree: ArchitectureCandidateWorktree = {
  id: 'repo:nested',
  path: 'D:/code/orca/worktrees/release',
  hostId: 'local',
  displayName: 'release',
  isFolder: false
}

const remoteMainWorktree: ArchitectureCandidateWorktree = {
  id: 'repo:remote-main',
  path: 'C:/Users/ergr1/orca/workspaces/orca/main',
  hostId: 'runtime:env-1',
  displayName: 'remote-main',
  isFolder: false
}

describe('resolveSessionArchitectureTarget', () => {
  it('scans the session launch subfolder when pinned inside the active worktree', () => {
    const target = resolveSessionArchitectureTarget({
      activeWorktree: activeRepo,
      knownWorktrees: [activeRepo, mainWorktree, nestedWorktree],
      launchDirectory: 'D:\\code\\orca\\mobile'
    })

    expect(target).toEqual({
      worktree: activeRepo,
      scanPath: 'D:\\code\\orca\\mobile',
      name: 'feat/workbench-pipeline-wip/mobile',
      excludePaths: []
    })
  })

  it('redirects to the sibling worktree when all session edits target another local worktree', () => {
    const target = resolveSessionArchitectureTarget({
      activeWorktree: activeRepo,
      knownWorktrees: [activeRepo, mainWorktree, nestedWorktree, remoteMainWorktree],
      launchDirectory: 'D:/code/orca',
      editedPaths: [
        'C:/Users/ergr1/orca/workspaces/orca/main/src/renderer/src/components/app-rail/AppRail.tsx',
        'C:/Users/ergr1/orca/workspaces/orca/main/src/renderer/src/components/sidebar/index.tsx'
      ]
    })

    expect(target).toEqual({
      worktree: mainWorktree,
      scanPath: 'C:/Users/ergr1/orca/workspaces/orca/main',
      name: 'main',
      excludePaths: []
    })
  })

  it('keeps the active worktree and excludes nested worktrees when edits touch the active tree', () => {
    const target = resolveSessionArchitectureTarget({
      activeWorktree: activeRepo,
      knownWorktrees: [activeRepo, mainWorktree, nestedWorktree],
      editedPaths: ['D:/code/orca/src/main/index.ts']
    })

    expect(target).toEqual({
      worktree: activeRepo,
      scanPath: 'D:/code/orca',
      name: 'feat/workbench-pipeline-wip',
      excludePaths: ['D:/code/orca/worktrees/release']
    })
  })

  it('does not cross hosts when matching edited paths', () => {
    const target = resolveSessionArchitectureTarget({
      activeWorktree: activeRepo,
      knownWorktrees: [activeRepo, remoteMainWorktree],
      editedPaths: ['C:/Users/ergr1/orca/workspaces/orca/main/src/index.ts']
    })

    expect(target?.worktree.id).toBe('repo:feat')
    expect(target?.scanPath).toBe('D:/code/orca')
  })

  it('resolves a floating local session to its pinned launch directory', () => {
    const floating: ArchitectureCandidateWorktree = {
      id: 'global-floating-terminal',
      path: 'C:/Users/ergr1',
      hostId: 'local',
      isFolder: true
    }

    const localTarget = resolveSessionArchitectureTarget({
      activeWorktree: floating,
      knownWorktrees: [activeRepo],
      launchDirectory: 'D:/code/scratch-app',
      allowFloatingLocal: true
    })
    expect(localTarget).toEqual({
      worktree: {
        ...floating,
        path: 'D:/code/scratch-app',
        displayName: 'scratch-app',
        isFolder: true
      },
      scanPath: 'D:/code/scratch-app',
      name: 'scratch-app',
      excludePaths: []
    })

    const unpinnedTarget = resolveSessionArchitectureTarget({
      activeWorktree: floating,
      knownWorktrees: [activeRepo],
      allowFloatingLocal: true
    })
    expect(unpinnedTarget).toBeNull()
  })

  it('excludes only same-host nested worktrees under the scan root', () => {
    expect(
      nestedExcludePathsForScan(
        'D:/code/orca',
        [
          activeRepo,
          nestedWorktree,
          {
            id: 'repo:other-host-nested',
            path: 'D:/code/orca/worktrees/remote',
            hostId: 'runtime:env-1',
            isFolder: false
          }
        ],
        'local'
      )
    ).toEqual(['D:/code/orca/worktrees/release'])
  })
})
