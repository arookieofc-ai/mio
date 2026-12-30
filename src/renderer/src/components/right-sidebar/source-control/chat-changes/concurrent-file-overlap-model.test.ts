import { describe, expect, it } from 'vitest'
import type { NativeChatTurnDiff } from '../../../../../../shared/native-chat/tools/native-chat-turn-diffs'
import type { ChatTurnDiffSessionRecord } from '@/store/native-chat/chat-turn-diffs-store'
import { buildConcurrentFileOverlap } from './concurrent-file-overlap-model'

function record(tabId: string, paths: string[], sessionId = tabId): ChatTurnDiffSessionRecord {
  const turnDiffs = new Map<string, NativeChatTurnDiff>()
  const turnMetaByKey = new Map()
  for (const [index, path] of paths.entries()) {
    const turnKey = `turn-${index + 1}`
    const target = { messageId: `${tabId}-${index + 1}`, editKey: 'edit', fileIndex: 0 }
    turnDiffs.set(turnKey, {
      files: [{ path, added: 2, removed: 1, truncated: false, deleted: false, target, edits: [] }],
      added: 2,
      removed: 1,
      truncated: false
    })
    turnMetaByKey.set(turnKey, { turnKey, turnNumber: index + 1, timestamp: index + 10 })
  }
  return {
    tabId,
    sessionId,
    worktreeId: 'folder:workspace',
    fileLinkContext: null,
    turnOrder: [...turnDiffs.keys()],
    turnDiffs,
    turnMetaByKey,
    sessionSummary: {
      fileCount: new Set(paths).size,
      added: paths.length * 2,
      removed: paths.length,
      truncated: false
    },
    latestTurnKey: [...turnDiffs.keys()].at(-1) ?? null,
    revision: 1
  }
}

describe('concurrent file overlap', () => {
  it('joins Windows Folder Workspace paths and retains the peer’s latest turn for that file', () => {
    const result = buildConcurrentFileOverlap({
      currentTabId: 'current',
      currentSessionId: 'current',
      rootPath: 'C:\\Projects\\Workbench',
      records: [
        record('current', ['.\\src\\Index.ts']),
        record('peer', ['c:/projects/workbench/SRC/index.ts', './src/index.ts', 'readme.md'])
      ]
    })
    expect(result.chatCount).toBe(2)
    expect(result.files).toHaveLength(1)
    expect(result.files[0]).toMatchObject({
      canonicalPath: 'c:/projects/workbench/src/index.ts',
      displayPath: 'src/Index.ts',
      currentTabFile: { tabId: 'current', added: 2 },
      peerTouches: [
        {
          tabId: 'peer',
          added: 4,
          removed: 2,
          turnCount: 2,
          latestTurnKey: 'turn-2',
          timestamp: 11,
          target: { messageId: 'peer-2' }
        }
      ]
    })
  })

  it('keeps POSIX case distinct and excludes duplicate chats and other workspaces', () => {
    expect(
      buildConcurrentFileOverlap({
        currentTabId: 'current',
        currentSessionId: 'session',
        rootPath: '/home/dev/workspace',
        records: [
          record('current', ['src/Index.ts'], 'session'),
          record('duplicate', ['./src/Index.ts'], 'session'),
          record('ssh-peer', ['/home/dev/workspace/src/index.ts']),
          { ...record('unrelated', ['src/Index.ts']), worktreeId: 'other-workspace' },
          record('empty', [])
        ]
      })
    ).toEqual({ files: [], chatCount: 0 })
  })

  it('resolves a peer’s relative path against its SSH chat base', () => {
    const rootPath = '/home/dev/workspace'
    const result = buildConcurrentFileOverlap({
      currentTabId: 'current',
      currentSessionId: 'current',
      rootPath,
      records: [
        record('current', ['/home/dev/workspace/packages/editor/src/session.ts']),
        {
          ...record('peer', ['./src/session.ts']),
          fileLinkContext: {
            worktreeId: 'folder:workspace',
            worktreePath: rootPath,
            pathBase: '/home/dev/workspace/packages/editor',
            sourceTabId: 'peer',
            runtimeEnvironmentId: 'ssh-host'
          }
        }
      ]
    })

    expect(result.files.map((file) => file.displayPath)).toEqual(['packages/editor/src/session.ts'])
  })
})
