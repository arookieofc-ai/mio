// @vitest-environment happy-dom
import { renderHook } from '@testing-library/react'
import { expect, it } from 'vitest'
import type { NativeChatMessage } from '../../../../../../shared/native-chat/native-chat-types'
import type { NativeChatFileLinkContext } from '../../links/actions/native-chat-file-link-context'
import { useNativeChatTurnDiffs } from './use-native-chat-turn-diffs'

const NO_SUBAGENT_ROWS = [] as const
const CONTEXT: NativeChatFileLinkContext = {
  worktreeId: 'worktree',
  worktreePath: '/repo',
  runtimeEnvironmentId: null
}

function change(id: string, path: string, kind: string, diff: string): NativeChatMessage {
  return {
    id,
    role: 'assistant',
    source: 'transcript',
    timestamp: 1,
    blocks: [
      {
        type: 'tool-call',
        name: 'apply_patch',
        state: 'completed',
        input: { changes: [{ path, kind: { type: kind }, diff }] }
      }
    ]
  }
}

it('merges a relative and an absolute spelling of one file into one row', () => {
  const messages = [
    change('add', 'page.html', 'add', '<p>new</p>'),
    change('delete', '/repo/page.html', 'delete', '<p>new</p>')
  ]
  const { result } = renderHook(() =>
    useNativeChatTurnDiffs(
      { messages, turnKeys: ['t', 't'], liveTurnKey: 't' },
      NO_SUBAGENT_ROWS,
      CONTEXT
    )
  )
  expect(
    result.current.turnDiffs.get('t')?.files.map((file) => [file.path, file.edits.length])
  ).toEqual([['/repo/page.html', 2]])
})
