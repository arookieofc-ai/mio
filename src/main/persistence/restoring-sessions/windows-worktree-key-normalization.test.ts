import { describe, expect, it } from 'vitest'
import { getDefaultWorkspaceSession } from '../../../shared/mio-profiles/constants'
import type { PersistedMobileClientTabSelections } from '../../../shared/mio-profiles/persisted-state-types'
import type { Repo } from '../../../shared/repository/repo-types'
import type { Tab, TabGroup } from '../../../shared/workspace-layout/tab-groups/tab-types'
import type { WorkspaceSessionState } from '../../../shared/workspace-session/workspace-session-state-types'
import { normalizeLocalWindowsMobileClientTabSelections } from './windows-mobile-tab-selection-normalization'
import {
  collectLocalWindowsKeyNormalizationOptions,
  normalizeLocalWindowsWorkspaceSessionKeys
} from './windows-worktree-key-normalization'

const FORWARD_ID = 'repo-local::D:/code/orca'
const BACKSLASH_ID = 'repo-local::D:\\code\\orca'
const SSH_BACKSLASH_ID = 'repo-ssh::D:\\remote\\orca'
const WSL_UNC_ID = 'repo-wsl::\\\\wsl.localhost\\Ubuntu\\home\\dev\\orca'
const FOLDER_ID = 'folder:workspace-1'

function makeChatTab(id: string, entityId: string, worktreeId: string, groupId: string): Tab {
  return {
    id,
    entityId,
    groupId,
    worktreeId,
    contentType: 'agent-session',
    label: 'Codex',
    customLabel: null,
    color: null,
    sortOrder: 0,
    createdAt: 1,
    agentSessionAgent: 'codex'
  }
}

function makeGroup(
  id: string,
  worktreeId: string,
  tabOrder: string[],
  activeTabId: string | null
): TabGroup {
  return { id, worktreeId, activeTabId, tabOrder }
}

describe('windows-worktree-key-normalization', () => {
  it('merges split D:/ and D:\\ session records without data loss, remaps folded group IDs, and is idempotent', () => {
    const repos: Repo[] = [
      { id: 'repo-local', path: 'D:/code/orca', displayName: 'orca', badgeColor: '', addedAt: 1 },
      {
        id: 'repo-ssh',
        path: 'D:\\remote\\orca',
        displayName: 'remote',
        badgeColor: '',
        addedAt: 1,
        connectionId: 'ssh-win'
      },
      {
        id: 'repo-wsl',
        path: '\\\\wsl.localhost\\Ubuntu\\home\\dev\\orca',
        displayName: 'wsl',
        badgeColor: '',
        addedAt: 1
      }
    ]
    const options = collectLocalWindowsKeyNormalizationOptions(repos)
    const session: WorkspaceSessionState = {
      ...getDefaultWorkspaceSession(),
      activeWorktreeId: BACKSLASH_ID,
      activeWorkspaceKey: `worktree:${BACKSLASH_ID}`,
      unifiedTabs: {
        [FORWARD_ID]: [makeChatTab('tab-devin', 'd17413a8', FORWARD_ID, 'group-canonical')],
        [BACKSLASH_ID]: [
          makeChatTab('tab-codex-1', '686d0557', BACKSLASH_ID, 'group-legacy'),
          makeChatTab('tab-codex-2', '8ab87961', BACKSLASH_ID, 'group-legacy')
        ],
        [SSH_BACKSLASH_ID]: [makeChatTab('tab-ssh', 'ssh-sess', SSH_BACKSLASH_ID, 'group-ssh')],
        [WSL_UNC_ID]: [makeChatTab('tab-wsl', 'wsl-sess', WSL_UNC_ID, 'group-wsl')],
        [FOLDER_ID]: [makeChatTab('tab-folder', 'folder-sess', FOLDER_ID, 'group-folder')]
      },
      tabGroups: {
        [FORWARD_ID]: [makeGroup('group-canonical', FORWARD_ID, ['tab-devin'], 'tab-devin')],
        [BACKSLASH_ID]: [
          makeGroup('group-legacy', BACKSLASH_ID, ['tab-codex-1', 'tab-codex-2'], 'tab-codex-1')
        ],
        [SSH_BACKSLASH_ID]: [makeGroup('group-ssh', SSH_BACKSLASH_ID, ['tab-ssh'], 'tab-ssh')],
        [WSL_UNC_ID]: [makeGroup('group-wsl', WSL_UNC_ID, ['tab-wsl'], 'tab-wsl')],
        [FOLDER_ID]: [makeGroup('group-folder', FOLDER_ID, ['tab-folder'], 'tab-folder')]
      },
      tabGroupLayouts: {
        [FORWARD_ID]: { type: 'leaf', groupId: 'group-canonical' },
        [BACKSLASH_ID]: { type: 'leaf', groupId: 'group-legacy' }
      },
      activeGroupIdByWorktree: {
        [FORWARD_ID]: 'group-canonical',
        [BACKSLASH_ID]: 'group-legacy'
      },
      openFilesByWorktree: {
        [FORWARD_ID]: [
          {
            filePath: 'D:/code/orca/a.ts',
            relativePath: 'a.ts',
            worktreeId: FORWARD_ID,
            language: 'ts'
          }
        ],
        [BACKSLASH_ID]: [
          {
            filePath: 'D:/code/orca/b.ts',
            relativePath: 'b.ts',
            worktreeId: BACKSLASH_ID,
            language: 'ts'
          }
        ]
      }
    }

    const first = normalizeLocalWindowsWorkspaceSessionKeys(session, options)
    expect(first.changed).toBe(true)
    expect(first.session.activeWorktreeId).toBe(FORWARD_ID)
    expect(first.session.activeWorkspaceKey).toBe(`worktree:${FORWARD_ID}`)
    expect(first.session.unifiedTabs?.[BACKSLASH_ID]).toBeUndefined()
    expect(first.session.tabGroups?.[BACKSLASH_ID]).toBeUndefined()
    expect(first.session.tabGroupLayouts?.[BACKSLASH_ID]).toBeUndefined()

    const mergedTabs = first.session.unifiedTabs?.[FORWARD_ID] ?? []
    expect(mergedTabs.map((tab) => tab.id)).toEqual(['tab-devin', 'tab-codex-1', 'tab-codex-2'])
    expect(mergedTabs.every((tab) => tab.worktreeId === FORWARD_ID)).toBe(true)
    expect(mergedTabs.every((tab) => tab.groupId === 'group-canonical')).toBe(true)

    const mergedGroups = first.session.tabGroups?.[FORWARD_ID] ?? []
    expect(mergedGroups).toEqual([
      {
        id: 'group-canonical',
        worktreeId: FORWARD_ID,
        activeTabId: 'tab-devin',
        tabOrder: ['tab-devin', 'tab-codex-1', 'tab-codex-2']
      }
    ])
    expect(
      first.session.openFilesByWorktree?.[FORWARD_ID]?.map((file) => file.relativePath)
    ).toEqual(['a.ts', 'b.ts'])
    expect(first.foldedGroupRemap.get(FORWARD_ID)?.get('group-legacy')).toBe('group-canonical')

    // Remote SSH, WSL UNC, and folder keys must remain completely untouched.
    expect(first.session.unifiedTabs?.[SSH_BACKSLASH_ID]?.map((t) => t.id)).toEqual(['tab-ssh'])
    expect(first.session.unifiedTabs?.[WSL_UNC_ID]?.map((t) => t.id)).toEqual(['tab-wsl'])
    expect(first.session.unifiedTabs?.[FOLDER_ID]?.map((t) => t.id)).toEqual(['tab-folder'])

    // Remap polluted mobileClientTabSelectionsByDeviceId entries pointing at the folded legacy group.
    const mobileSelections: PersistedMobileClientTabSelections = {
      'device-phone': {
        [FORWARD_ID]: {
          activeTabId: 'tab-codex-1',
          activeGroupId: 'group-legacy',
          activeTabIdByGroupId: { 'group-legacy': 'tab-codex-1' },
          recentTabIds: ['tab-devin']
        },
        [BACKSLASH_ID]: {
          activeTabId: 'tab-codex-2',
          activeGroupId: 'group-legacy',
          activeTabIdByGroupId: { 'group-legacy': 'tab-codex-2' },
          recentTabIds: ['tab-codex-2']
        },
        [SSH_BACKSLASH_ID]: {
          activeTabId: 'tab-ssh',
          activeGroupId: 'group-ssh',
          activeTabIdByGroupId: { 'group-ssh': 'tab-ssh' }
        }
      }
    }
    const normalizedSelections = normalizeLocalWindowsMobileClientTabSelections(mobileSelections, {
      workspaceSession: first.session,
      foldedGroupRemap: first.foldedGroupRemap,
      canonicalByIdentity: first.canonicalByIdentity,
      options
    })
    expect(normalizedSelections.changed).toBe(true)
    expect(normalizedSelections.selections['device-phone']?.[BACKSLASH_ID]).toBeUndefined()
    expect(normalizedSelections.selections['device-phone']?.[FORWARD_ID]).toEqual({
      activeTabId: 'tab-codex-1',
      activeGroupId: 'group-canonical',
      activeTabIdByGroupId: { 'group-canonical': 'tab-codex-1' },
      recentTabIds: ['tab-devin', 'tab-codex-2']
    })
    expect(normalizedSelections.selections['device-phone']?.[SSH_BACKSLASH_ID]?.activeGroupId).toBe(
      'group-ssh'
    )

    // Second pass is a strict no-op (idempotent).
    const second = normalizeLocalWindowsWorkspaceSessionKeys(first.session, options)
    expect(second.changed).toBe(false)
    expect(second.session).toBe(first.session)
    const secondSelections = normalizeLocalWindowsMobileClientTabSelections(
      normalizedSelections.selections,
      {
        workspaceSession: second.session,
        foldedGroupRemap: second.foldedGroupRemap,
        canonicalByIdentity: second.canonicalByIdentity,
        options
      }
    )
    expect(secondSelections.changed).toBe(false)
    expect(secondSelections.selections).toBe(normalizedSelections.selections)
  })
})
