import { useMemo, useState } from 'react'
import { makeFolderWorkspace } from '@/store/folder-workspaces/folder-workspace.test-fixture'
import { defineFixture } from '../../../../component-fixtures/component-fixture'
import { nativeChatTurnDiffs } from '../../../../../../shared/native-chat/tools/native-chat-turn-diffs'
import { publishChatTurnDiffs } from '@/store/native-chat/chat-turn-diffs-store'
import type { NativeChatTurnDiffFile } from '../../../../../../shared/native-chat/tools/native-chat-turn-diffs'
import type { ChatTurnDiffSessionRecord } from '@/store/native-chat/chat-turn-diffs-store'
import { buildChatDiffTimeline } from './chat-diff-timeline-model'
import { ChatDiffTimeline } from './ChatDiffTimeline'
import { ChatSessionChangesSection } from './ChatSessionChangesSection'

const ROOT = '/workspace'

type FileSeed = { path: string; added: number; removed: number }

function filesOf(seeds: readonly FileSeed[]): NativeChatTurnDiffFile[] {
  return seeds.map((seed) => ({
    path: seed.path,
    added: seed.added,
    removed: seed.removed,
    truncated: false,
    deleted: false,
    target: { messageId: seed.path, editKey: seed.path, fileIndex: 0 },
    edits: []
  }))
}

function recordOf(
  turns: readonly { key: string; prompt: string; files: readonly FileSeed[] }[]
): ChatTurnDiffSessionRecord {
  const turnDiffs = new Map(
    turns.map((turn) => [
      turn.key,
      {
        files: filesOf(turn.files),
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
        { turnKey: turn.key, turnNumber: index + 1, promptPreview: turn.prompt }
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

function Harness({
  record,
  filterQuery = ''
}: {
  record: ChatTurnDiffSessionRecord
  filterQuery?: string
}): React.JSX.Element {
  const timeline = useMemo(
    () => buildChatDiffTimeline(record, filterQuery, ROOT),
    [filterQuery, record]
  )
  const [selectedTurnKey, setSelectedTurnKey] = useState<string | null>(null)
  return (
    <div className="w-full bg-background">
      <ChatDiffTimeline
        timeline={timeline}
        rootPath={ROOT}
        selectedTurnKey={
          selectedTurnKey && timeline.steps.some((step) => step.turnKey === selectedTurnKey)
            ? selectedTurnKey
            : (timeline.steps.at(-1)?.turnKey ?? null)
        }
        canOpenFiles
        onSelectTurn={setSelectedTurnKey}
        onReveal={() => undefined}
        onOpenFile={() => undefined}
      />
    </div>
  )
}

const MULTI_TURN_RECORD = recordOf([
  {
    key: 't1',
    prompt: 'Extract the bucket interface',
    files: [
      { path: `${ROOT}/src/services/rate-limit/bucket.ts`, added: 34, removed: 6 },
      { path: `${ROOT}/src/services/session-tracker.ts`, added: 4, removed: 1 }
    ]
  },
  {
    key: 't2',
    prompt: 'Replace the atomic counter with a Lua script',
    files: [{ path: `${ROOT}/src/services/rate-limit/redis-store.ts`, added: 48, removed: 22 }]
  },
  {
    key: 't3',
    prompt: 'Emit Retry-After headers from the guard middleware',
    files: [
      { path: `${ROOT}/src/middleware/guard.ts`, added: 29, removed: 14 },
      { path: `${ROOT}/src/services/rate-limit/redis-store.ts`, added: 12, removed: 3 }
    ]
  },
  {
    key: 't4',
    prompt: 'Drop the legacy fixed-window fallback',
    files: [
      { path: `${ROOT}/src/middleware/guard.ts`, added: 8, removed: 31 },
      { path: `${ROOT}/tests/rate-limit.spec.ts`, added: 63, removed: 12 }
    ]
  }
])

function fixture(record: ChatTurnDiffSessionRecord, width: number, filterQuery = '') {
  return defineFixture({
    width,
    render: () => <Harness record={record} filterQuery={filterQuery} />
  })
}

export const multiTurn = fixture(MULTI_TURN_RECORD, 320)
export const singleTurn = fixture(
  recordOf([
    {
      key: 't1',
      prompt: 'Fix the off-by-one in the pager',
      files: [{ path: `${ROOT}/src/navigation/pager.ts`, added: 3, removed: 1 }]
    }
  ]),
  320
)
export const filteredNarrow = fixture(MULTI_TURN_RECORD, 220, 'guard')

function editTurnMessage(id: string, filePath: string, oldString: string, newString: string) {
  return {
    id,
    role: 'assistant' as const,
    source: 'transcript' as const,
    timestamp: 1,
    blocks: [
      {
        type: 'tool-call' as const,
        name: 'Edit',
        state: 'completed' as const,
        input: { file_path: filePath, old_string: oldString, new_string: newString }
      }
    ]
  }
}

const SECTION_TURNS = [
  { prompt: 'Extract the bucket interface', file: `${ROOT}/src/rate-limit/bucket.ts` },
  { prompt: 'Swap INCR for the Lua script', file: `${ROOT}/src/rate-limit/redis-store.ts` },
  { prompt: 'Emit Retry-After headers', file: `${ROOT}/src/middleware/guard.ts` }
]

export const sectionByTurn = defineFixture({
  width: 340,
  store: {
    activeWorktreeId: 'folder:workspace',
    activeWorkspaceKey: 'folder:workspace',
    folderWorkspaces: [makeFolderWorkspace({ id: 'workspace', folderPath: ROOT })],
    unifiedTabsByWorktree: {
      'folder:workspace': [
        {
          id: 'chat',
          entityId: 'session',
          groupId: 'group',
          worktreeId: 'folder:workspace',
          contentType: 'agent-session',
          agentSessionAgent: 'codex',
          label: 'Rate limiter',
          customLabel: null,
          color: null,
          sortOrder: 0,
          createdAt: 1
        }
      ]
    },
    groupsByWorktree: {
      'folder:workspace': [
        { id: 'group', worktreeId: 'folder:workspace', activeTabId: 'chat', tabOrder: ['chat'] }
      ]
    }
  },
  setup: () => {
    const turnDiffs = nativeChatTurnDiffs(
      SECTION_TURNS.map((turn) =>
        editTurnMessage(turn.prompt, turn.file, `before ${turn.prompt}`, `after ${turn.prompt}`)
      ),
      SECTION_TURNS.map((turn) => turn.prompt)
    )
    publishChatTurnDiffs({
      tabId: 'chat',
      sessionId: 'session',
      worktreeId: 'folder:workspace',
      fileLinkContext: {
        worktreeId: 'folder:workspace',
        worktreePath: ROOT,
        sourceTabId: 'chat',
        runtimeEnvironmentId: null
      },
      turnDiffs,
      latestTurnKey: SECTION_TURNS.at(-1)!.prompt,
      turnMetaByKey: new Map(
        SECTION_TURNS.map((turn, index) => [
          turn.prompt,
          { turnKey: turn.prompt, turnNumber: index + 1, promptPreview: turn.prompt }
        ])
      )
    })
  },
  render: () => (
    <ChatSessionChangesSection worktreeId="folder:workspace" worktreePath={ROOT} showInlineFilter />
  ),
  interact: async (frame) => {
    frame.querySelector<HTMLButtonElement>('[data-testid="chat-changes-mode-by-turn"]')?.click()
    for (let i = 0; i < 30 && !frame.querySelector('[data-testid="chat-diff-timeline"]'); i++) {
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
    }
    if (!frame.querySelector('[data-testid="chat-diff-timeline"]')) {
      throw new Error('Timeline did not render in by-turn mode')
    }
    const chips = frame.querySelectorAll<HTMLButtonElement>('[data-timeline-turn-key]')
    if (chips.length !== SECTION_TURNS.length) {
      throw new Error('Timeline chips do not match turns')
    }
    chips[0]!.click()
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
    if (chips[0]!.getAttribute('aria-pressed') !== 'true') {
      throw new Error('Selecting a timeline turn did not select its chip')
    }
    const firstTurnSection = frame.querySelector<HTMLElement>(
      `[data-turn-key="${SECTION_TURNS[0]!.prompt}"] > button`
    )
    if (firstTurnSection?.getAttribute('aria-expanded') !== 'true') {
      throw new Error('Selecting a timeline turn did not expand its section')
    }
  }
})
