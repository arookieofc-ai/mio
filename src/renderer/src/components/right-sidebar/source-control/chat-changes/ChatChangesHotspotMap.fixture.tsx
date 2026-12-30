import { defineFixture } from '../../../../component-fixtures/component-fixture'
import type {
  NativeChatTurnDiff,
  NativeChatTurnDiffFile
} from '../../../../../../shared/native-chat/tools/native-chat-turn-diffs'
import type { ChatTurnDiffSessionRecord } from '@/store/native-chat/chat-turn-diffs-store'
import { ChatChangesHotspotMap } from './ChatChangesHotspotMap'

const ROOT = '/workspace/rate-limiter'

type FileSeed = { path: string; added: number; removed: number }

function filesOf(seeds: readonly FileSeed[], messageId: string): NativeChatTurnDiffFile[] {
  return seeds.map((seed) => ({
    path: seed.path,
    added: seed.added,
    removed: seed.removed,
    truncated: false,
    deleted: false,
    target: { messageId, editKey: seed.path, fileIndex: 0 },
    edits: []
  }))
}

function recordOf(
  turns: readonly { key: string; files: readonly FileSeed[] }[]
): ChatTurnDiffSessionRecord {
  const turnDiffs = new Map<string, NativeChatTurnDiff>(
    turns.map((turn) => [
      turn.key,
      {
        files: filesOf(turn.files, turn.key),
        added: turn.files.reduce((sum, file) => sum + file.added, 0),
        removed: turn.files.reduce((sum, file) => sum + file.removed, 0),
        truncated: false
      }
    ])
  )
  return {
    tabId: 'chat',
    sessionId: 'session',
    worktreeId: 'folder:workspace',
    fileLinkContext: {
      worktreeId: 'folder:workspace',
      worktreePath: ROOT,
      sourceTabId: 'chat',
      runtimeEnvironmentId: null
    },
    turnOrder: turns.map((turn) => turn.key),
    turnMetaByKey: new Map(
      turns.map((turn, index) => [
        turn.key,
        { turnKey: turn.key, turnNumber: index + 1, promptPreview: turn.key }
      ])
    ),
    turnDiffs,
    sessionSummary: {
      fileCount: new Set(turns.flatMap((turn) => turn.files.map((file) => file.path))).size,
      added: turns.reduce(
        (sum, turn) => sum + turn.files.reduce((inner, file) => inner + file.added, 0),
        0
      ),
      removed: turns.reduce(
        (sum, turn) => sum + turn.files.reduce((inner, file) => inner + file.removed, 0),
        0
      ),
      truncated: false
    },
    latestTurnKey: turns.at(-1)?.key ?? null,
    revision: 1
  }
}

const RECORD = recordOf([
  {
    key: 'Extract the bucket interface',
    files: [
      { path: `${ROOT}/src/services/rate-limit/bucket.ts`, added: 34, removed: 6 },
      { path: `${ROOT}/src/services/session-tracker.ts`, added: 4, removed: 1 }
    ]
  },
  {
    key: 'Replace the atomic counter with a Lua script',
    files: [
      { path: `${ROOT}/src/services/rate-limit/redis-store.ts`, added: 48, removed: 22 },
      { path: `${ROOT}/src/services/rate-limit/bucket.ts`, added: 9, removed: 2 }
    ]
  },
  {
    key: 'Emit Retry-After headers from the guard middleware',
    files: [
      { path: `${ROOT}/src/middleware/guard.ts`, added: 29, removed: 14 },
      { path: `${ROOT}/src/services/rate-limit/redis-store.ts`, added: 12, removed: 3 },
      { path: `${ROOT}/src/services/rate-limit/bucket.ts`, added: 6, removed: 1 }
    ]
  },
  {
    key: 'Drop the legacy fixed-window fallback',
    files: [
      { path: `${ROOT}/src/middleware/guard.ts`, added: 8, removed: 31 },
      { path: `${ROOT}/tests/rate-limit.spec.ts`, added: 63, removed: 12 },
      { path: `${ROOT}/src/services/rate-limit/window.ts`, added: 0, removed: 118 }
    ]
  },
  {
    key: 'Document the derated API contract',
    files: [
      { path: `${ROOT}/docs/rate-limiting.md`, added: 41, removed: 5 },
      { path: `${ROOT}/src/types/rate-limit.ts`, added: 11, removed: 4 }
    ]
  }
])

function Harness({ defaultOpen }: { defaultOpen: boolean }): React.JSX.Element {
  return (
    <div className="w-full bg-background">
      <ChatChangesHotspotMap
        record={RECORD}
        filterQuery=""
        rootPath={ROOT}
        tabId="chat"
        canOpen
        defaultOpen={defaultOpen}
      />
    </div>
  )
}

export const wide = defineFixture({
  width: 340,
  render: () => <Harness defaultOpen />
})

export const narrow = defineFixture({
  width: 220,
  render: () => <Harness defaultOpen />
})

export const collapsed = defineFixture({
  width: 340,
  render: () => <Harness defaultOpen={false} />
})
