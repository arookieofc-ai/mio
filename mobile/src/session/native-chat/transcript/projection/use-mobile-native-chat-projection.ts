import { useLayoutEffect, useMemo, useRef } from 'react'
import { revisedInPlace } from '../../../../../../src/shared/agent-session/view/revised-in-place-lists'
import type { AgentType } from '../../../../../../src/shared/agent-status/contracts/agent-status-types'
import type { NativeChatMessage } from '../../../../../../src/shared/native-chat/native-chat-types'
import {
  isPullRequestEventMessage,
  withoutPullRequestEventMessages
} from '../../../../../../src/shared/native-chat/transcript/notices/native-chat-pull-request-event'
import {
  projectMobileNativeChatMessages,
  type MobileNativeChatProjection
} from './mobile-native-chat-projection'
import {
  foldAutomationRunCards,
  joinsAutomationRunFold
} from '../../../../../../src/shared/native-chat/transcript/native-chat-transcript-projection'

function skipUnaffectedRevisions(
  project: (messages: NativeChatMessage[]) => NativeChatMessage[],
  affectsProjection: (message: NativeChatMessage) => boolean
) {
  const unchanged = new WeakSet<readonly NativeChatMessage[]>()
  return (messages: NativeChatMessage[]) => {
    const revision = revisedInPlace(messages)
    const rows =
      revision &&
      unchanged.has(revision.from) &&
      !revision.at.some((index) => affectsProjection(messages[index]!))
        ? messages
        : project(messages)
    if (rows === messages) {
      unchanged.add(messages)
    }
    return rows
  }
}

const foldRuns = skipUnaffectedRevisions(foldAutomationRunCards, joinsAutomationRunFold)
const hideCiResults = skipUnaffectedRevisions(
  withoutPullRequestEventMessages,
  isPullRequestEventMessage
)

/** The rows the chat draws. CI result lines leave after projection, so a setting flip rebuilds nothing. */
export function useMobileNativeChatProjection(
  messages: readonly NativeChatMessage[],
  agent: AgentType,
  scope: readonly unknown[],
  showsCiResultLines: boolean
): NativeChatMessage[] {
  const projected = useProjectedRows(messages, agent, scope)
  // Across the whole chat: a wait's rows and a run's twin card sit in different fold units.
  const rows = useMemo(() => foldRuns(projected), [projected])
  return useMemo(
    () => (showsCiResultLines ? rows : hideCiResults(rows)),
    [rows, showsCiResultLines]
  )
}

function useProjectedRows(
  messages: readonly NativeChatMessage[],
  agent: AgentType,
  scope: readonly unknown[]
): NativeChatMessage[] {
  const committed = useRef<{
    scope: readonly unknown[]
    projection: MobileNativeChatProjection
  } | null>(null)
  const state = committed.current
  const currentScope =
    state &&
    scope.length === state.scope.length &&
    scope.every((part, index) => Object.is(part, state.scope[index]))
      ? state.scope
      : scope
  const projection = useMemo(() => {
    const previous = committed.current
    return projectMobileNativeChatMessages(
      messages,
      agent,
      previous?.scope === currentScope ? previous.projection : undefined
    )
  }, [messages, agent, currentScope])
  useLayoutEffect(() => {
    committed.current = { scope: currentScope, projection }
  }, [currentScope, projection])
  return projection.rows
}
