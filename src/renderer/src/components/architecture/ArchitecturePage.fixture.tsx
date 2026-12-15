import { defineFixture } from '../../component-fixtures/component-fixture'
import { makeFolderWorkspace } from '@/store/folder-workspaces/folder-workspace.test-fixture'
import { publishChatTurnDiffs } from '@/store/native-chat/chat-turn-diffs-store'
import { nativeChatTurnDiffs } from '../../../../shared/native-chat/tools/native-chat-turn-diffs'
import ArchitecturePage from './ArchitecturePage'

const sources = [
  ['desktop/App.tsx', '../client/request'],
  ['mobile/App.tsx', '../client/request'],
  ['client/request.ts', '../protocol/message'],
  ['server/handler.ts', '../protocol/message'],
  ['server/handler.ts', '../storage/query']
]
const files = [
  'desktop/App.tsx',
  'mobile/App.tsx',
  'client/request.ts',
  'protocol/message.ts',
  'server/handler.ts',
  'storage/query.ts'
]

function architecture(width: number, height: number) {
  const worktreeId = 'folder:architecture'
  const root = '/architecture'
  return defineFixture({
    width,
    store: {
      activeView: 'architecture',
      activeWorktreeId: worktreeId,
      activeWorkspaceKey: worktreeId,
      folderWorkspaces: [
        makeFolderWorkspace({ id: 'architecture', name: 'Workspace API', folderPath: root })
      ]
    },
    setup: () => {
      window.api.fs.listFiles = async () => files
      window.api.fs.search = async () => ({
        files: sources.map(([relativePath, name]) => ({
          relativePath,
          filePath: `${root}/${relativePath}`,
          matches: [
            {
              line: 1,
              column: 1,
              matchLength: 6,
              lineContent: `import api from '${name}'`
            }
          ]
        })),
        totalMatches: sources.length,
        truncated: false
      })
      const turnDiffs = nativeChatTurnDiffs(
        ['protocol/message.ts', 'release.md'].map((path, i) => ({
          id: `edit${i}`,
          role: 'assistant',
          timestamp: i + 1,
          source: 'transcript',
          blocks: [
            {
              type: 'tool-call',
              name: 'Edit',
              state: 'completed',
              input: { file_path: `${root}/${path}`, old_string: 'v1', new_string: 'v2' }
            }
          ]
        })),
        ['first', 'second']
      )
      publishChatTurnDiffs({
        worktreeId,
        tabId: 'chat',
        sessionId: 'demo',
        fileLinkContext: { worktreeId, worktreePath: root, runtimeEnvironmentId: null },
        turnDiffs,
        latestTurnKey: 'second',
        turnMetaByKey: new Map([
          ['first', { turnKey: 'first', turnNumber: 1, promptPreview: 'Change the protocol' }],
          ['second', { turnKey: 'second', turnNumber: 2, promptPreview: 'Update release notes' }]
        ])
      })
    },
    render: () => (
      <div style={{ height }}>
        <ArchitecturePage />
      </div>
    )
  })
}

export const desktop = architecture(1280, 760)
export const narrow = architecture(400, 780)
