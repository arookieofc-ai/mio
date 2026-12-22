import { describe, expect, it } from 'vitest'
import type { ChatTurnDiffSessionRecord } from '@/store/native-chat/chat-turn-diffs-store'
import type {
  NativeChatTurnDiff,
  NativeChatTurnDiffFile
} from '../../../../../../shared/native-chat/tools/native-chat-turn-diffs'
import { buildChatChangesHotspots } from './chat-changes-hotspot-model'

type Seed = { path: string; added: number; removed: number }

function fileOf(seed: Seed): NativeChatTurnDiffFile {
  return {
    path: seed.path,
    added: seed.added,
    removed: seed.removed,
    truncated: false,
    deleted: false,
    target: { messageId: seed.path, editKey: 'edit', fileIndex: 0 },
    edits: []
  }
}

function recordOf(
  turns: readonly { key: string; files: readonly Seed[] }[],
  rootPath: string | null = '/workspace'
): ChatTurnDiffSessionRecord {
  const turnDiffs = new Map<string, NativeChatTurnDiff>(
    turns.map((turn) => [
      turn.key,
      {
        files: turn.files.map(fileOf),
        added: turn.files.reduce((sum, file) => sum + file.added, 0),
        removed: turn.files.reduce((sum, file) => sum + file.removed, 0),
        truncated: false
      }
    ])
  )
  return {
    tabId: 'chat',
    sessionId: null,
    worktreeId: null,
    fileLinkContext: rootPath
      ? {
          worktreeId: 'folder:workspace',
          worktreePath: rootPath,
          sourceTabId: 'chat',
          runtimeEnvironmentId: null
        }
      : null,
    turnOrder: turns.map((turn) => turn.key),
    turnDiffs,
    turnMetaByKey: new Map(),
    sessionSummary: { fileCount: 0, added: 0, removed: 0, truncated: false },
    latestTurnKey: turns.at(-1)?.key ?? null,
    revision: 1
  }
}

describe('chat change hotspots', () => {
  it('merges Windows path variants and ranks by the churn a user can compare', () => {
    const hotspots = buildChatChangesHotspots({
      record: recordOf([
        { key: 't1', files: [{ path: 'C:\\Work\\src\\Index.ts', added: 30, removed: 4 }] },
        { key: 't2', files: [{ path: 'c:/work/src/index.ts', added: 12, removed: 6 }] },
        { key: 't3', files: [{ path: 'C:\\Work\\src\\docs.md', added: 5, removed: 1 }] }
      ]),
      rootPath: 'C:\\Work'
    })

    expect(hotspots.totalFiles).toBe(2)
    expect(hotspots.totalAdded).toBe(47)
    expect(hotspots.totalRemoved).toBe(11)
    // The latest edit's casing labels the merged tile; its target opens that edit.
    expect(hotspots.tiles.map((tile) => tile.relativePath)).toEqual(['src/index.ts', 'src/docs.md'])
    expect(hotspots.tiles[0]).toMatchObject({
      added: 42,
      removed: 10,
      churn: 52,
      turnCount: 2,
      metric: 52,
      proportion: 1,
      turnKey: 't2'
    })
    expect(hotspots.tiles[0]?.target).toEqual({
      messageId: 'c:/work/src/index.ts',
      editKey: 'edit',
      fileIndex: 0
    })
    expect(hotspots.tiles.map((tile) => tile.proportion)).toEqual([1, 6 / 52])
    for (const tile of hotspots.tiles) {
      expect(tile.width).toBeGreaterThan(0)
      expect(tile.height).toBeGreaterThan(0)
      expect(tile.x).toBeGreaterThanOrEqual(0)
      expect(tile.y).toBeGreaterThanOrEqual(0)
      expect(tile.x + tile.width).toBeLessThanOrEqual(100)
      expect(tile.y + tile.height).toBeLessThanOrEqual(100)
    }
    expect(hotspots.tiles[0]!.width * hotspots.tiles[0]!.height).toBeGreaterThan(
      hotspots.tiles[1]!.width * hotspots.tiles[1]!.height
    )
  })

  it('sizes by distinct turns and keeps a file edited twice in one turn counted once', () => {
    const record = recordOf([
      {
        key: 't1',
        files: [
          { path: '/workspace/a.ts', added: 1, removed: 1 },
          { path: '/workspace/b.ts', added: 80, removed: 0 }
        ]
      },
      { key: 't2', files: [{ path: '/workspace/a.ts', added: 2, removed: 0 }] },
      { key: 't3', files: [{ path: '/workspace/a.ts', added: 3, removed: 0 }] }
    ])

    const hotspots = buildChatChangesHotspots({ record, metric: 'turns' })

    expect(hotspots.tiles.map((tile) => tile.relativePath)).toEqual(['a.ts', 'b.ts'])
    expect(hotspots.tiles[0]).toMatchObject({ turnCount: 3, metric: 3, churn: 7 })
    expect(hotspots.tiles[1]).toMatchObject({ turnCount: 1, metric: 1, churn: 80 })
    expect(hotspots.totalTouches).toBe(4)
  })

  it('keeps a Folder Workspace with no root path and reports the files the map omits', () => {
    const record = recordOf(
      [
        {
          key: 't1',
          files: [
            { path: 'src/a.ts', added: 4, removed: 0 },
            { path: 'src/b.ts', added: 3, removed: 0 },
            { path: 'src/c.ts', added: 2, removed: 0 }
          ]
        }
      ],
      null
    )
    expect(buildChatChangesHotspots({ record }).tiles).toHaveLength(3)

    const limited = buildChatChangesHotspots({ record, maxTiles: 2 })
    expect(limited.tiles.map((tile) => tile.relativePath)).toEqual(['src/a.ts', 'src/b.ts'])
    expect(limited.omittedFiles).toBe(1)
    expect(buildChatChangesHotspots({ record, filterQuery: 'c.ts' }).tiles).toHaveLength(1)
    expect(buildChatChangesHotspots({ record: recordOf([], null) })).toMatchObject({
      tiles: [],
      totalFiles: 0,
      totalAdded: 0,
      totalRemoved: 0
    })
  })
})
