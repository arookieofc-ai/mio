import { useMemo, useState } from 'react'
import type { NativeChatMessage } from '../../../../../shared/native-chat/native-chat-types'
import { messagesBesideStreamedTextAndCommands } from '../conversation/projection/native-chat-streamed-command-output'
import { createNativeChatTaskListHistory } from '../../../../../shared/native-chat/input/task-lists/native-chat-task-list-history'

/** Each message's earlier task lists. Task calls are never reply text, so a streaming reply keeps
 *  this across its text-only revisions. */
export function useNativeChatTaskListPredecessors(messages: readonly NativeChatMessage[]) {
  const structure = messagesBesideStreamedTextAndCommands(messages)
  const [history] = useState(createNativeChatTaskListHistory)
  return useMemo(() => history(structure), [history, structure])
}
