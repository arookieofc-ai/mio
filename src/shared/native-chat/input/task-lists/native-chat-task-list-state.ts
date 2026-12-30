import { removedTaskListPlanId } from './native-chat-task-list-frames'
import {
  callsTaskList,
  normalizeNativeChatTaskList,
  type NativeChatTaskList
} from './native-chat-task-list'
import type { NativeChatMessage, NativeChatToolCallBlock } from '../../native-chat-types'
import { pairToolBlocks } from '../../tools/native-chat-tool-pairs'

const snapshots = new WeakMap<NativeChatMessage, NativeChatTaskList | null>()
// Folding copies messages but keeps their blocks, so the list keeps its identity until the plan changes.
const callSnapshots = new WeakMap<NativeChatToolCallBlock, NativeChatTaskList | null>()

function callSnapshot(call: NativeChatToolCallBlock): NativeChatTaskList | null {
  const cached = callSnapshots.get(call)
  if (cached !== undefined) {
    return cached
  }
  const list = normalizeNativeChatTaskList(call.name, call.input)
  callSnapshots.set(call, list)
  return list
}

function latestSnapshot(message: NativeChatMessage): NativeChatTaskList | null {
  const cached = snapshots.get(message)
  if (cached !== undefined) {
    return cached
  }
  let list: NativeChatTaskList | null = null
  for (const { call, result } of pairToolBlocks(message.blocks)) {
    if (!call || call.state === 'failed' || result?.isError) {
      continue
    }
    list = callSnapshot(call) ?? list
  }
  snapshots.set(message, list)
  return list
}

/** The plan docked above the composer: the latest accepted snapshot, gone once it is emptied. */
export function nativeChatDockedTaskList(
  messages: readonly NativeChatMessage[]
): NativeChatTaskList | null {
  const removed = new Set<string>()
  for (let index = messages.length - 1; index >= 0; index--) {
    const message = messages[index]
    const removedId = removedTaskListPlanId(message)
    if (removedId) {
      removed.add(removedId)
      continue
    }
    if (message.role !== 'assistant' || !message.blocks.some(callsTaskList)) {
      continue
    }
    const list = latestSnapshot(message)
    if (list && (!list.planId || !removed.has(list.planId))) {
      return list.tasks.length > 0 ? list : null
    }
  }
  return null
}
