import { afterEach, expect, it, vi } from 'vitest'
import type { StateCreator } from 'zustand'
import { getDefaultWorkspaceSession } from '../../../../shared/mio-profiles/constants'
import type { Tab } from '../../../../shared/workspace-layout/tab-groups/tab-types'
import type { WslMovedProject } from '../../../../shared/wsl-move/wsl-moved-project'
import type { AppState } from '../types'
import { showKeptWslMovedChats } from './wsl-moved-kept-chats-restore'

const moved: WslMovedProject = {
  kind: 'repo',
  id: 'repo-1',
  displayName: 'repo',
  path: '\\\\wsl.localhost\\Ubuntu\\home\\dev\\repo',
  distro: 'Ubuntu'
}

const workspaceKey = 'repo-1::\\\\wsl.localhost\\Ubuntu\\home\\dev\\repo'

function chatTab(): Tab {
  return {
    id: 'agent-session:kept-chat',
    entityId: 'kept-chat',
    executionHostId: 'local',
    worktreeId: workspaceKey,
    groupId: 'group-1',
    contentType: 'agent-session',
    agentSessionAgent: 'codex',
    label: 'Kept chat',
    customLabel: null,
    color: null,
    sortOrder: 0,
    createdAt: 0
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

it('restores retained repository chats into a workspace absent from the hydrated tab map', async () => {
  const session = {
    ...getDefaultWorkspaceSession(),
    unifiedTabs: { [workspaceKey]: [chatTab()] }
  }
  const hydrateTabsSession = vi.fn()
  const state = {
    wslMovedProjects: [moved],
    unifiedTabsByWorktree: {},
    hydrateTabsSession
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: this fixture supplies every state field the helper reads.
  const get: Parameters<StateCreator<AppState>>[1] = () => state as unknown as AppState
  vi.stubGlobal('window', {
    api: { session: { get: vi.fn().mockResolvedValue(session) } }
  })

  await showKeptWslMovedChats(get)

  expect(hydrateTabsSession).toHaveBeenCalledOnce()
  expect(hydrateTabsSession).toHaveBeenCalledWith(
    expect.objectContaining({ unifiedTabs: { [workspaceKey]: expect.any(Array) } }),
    { replaceWorkspaceKeys: [workspaceKey], wslMovedChatWorkspaceKeys: [workspaceKey] }
  )
})
