import {
  callsTaskList,
  nativeChatTaskListTool,
  normalizeNativeChatTaskList,
  type NativeChatTaskList,
  type NativeChatTaskListTool
} from './native-chat-task-list'
import type {
  NativeChatBlock,
  NativeChatMessage,
  NativeChatToolCallBlock
} from '../../native-chat-types'
import { pairToolBlocks } from '../../tools/native-chat-tool-pairs'

export type NativeChatTaskListPredecessors = Readonly<
  Partial<Record<NativeChatTaskListTool, NativeChatToolCallBlock>>
>
export type NativeChatTaskListRow = { list: NativeChatTaskList; previous?: NativeChatTaskList }

function taskListFromCall(call: NativeChatToolCallBlock): NativeChatTaskList | null {
  return call.state === 'failed' ? null : normalizeNativeChatTaskList(call.name, call.input)
}

type AcceptedTaskCall = { tool: NativeChatTaskListTool; call: NativeChatToolCallBlock }
const acceptedTaskCalls = new WeakMap<NativeChatMessage, readonly AcceptedTaskCall[]>()

function taskCalls(message: NativeChatMessage): readonly AcceptedTaskCall[] {
  const cached = acceptedTaskCalls.get(message)
  if (cached) {
    return cached
  }
  const calls: AcceptedTaskCall[] = []
  for (const { call, result } of pairToolBlocks(message.blocks)) {
    const tool = call && nativeChatTaskListTool(call.name)
    if (call && tool && !result?.isError && taskListFromCall(call)) {
      calls.push({ tool, call })
    }
  }
  acceptedTaskCalls.set(message, calls)
  return calls
}

/** Store call identities so unchanged rows stay memoized, while prepends replace their context. */
export function nativeChatTaskListPredecessors(
  messages: readonly NativeChatMessage[]
): Map<string, NativeChatTaskListPredecessors> {
  return taskHistory(messages).history
}

function taskHistory(
  messages: readonly NativeChatMessage[],
  start = 0,
  previous: NativeChatTaskListPredecessors = {}
) {
  const history = new Map<string, NativeChatTaskListPredecessors>()
  for (let index = start; index < messages.length; index++) {
    const message = messages[index]!
    history.set(message.id, previous)
    if (message.role === 'user' || !message.blocks.some(callsTaskList)) {
      continue
    }
    const calls = taskCalls(message)
    if (!calls.length) {
      continue
    }
    const next = { ...previous }
    for (const { tool, call } of calls) {
      next[tool] = call
    }
    previous = next
  }
  return { messages, history, previous }
}

type TaskHistory = ReadonlyMap<string, NativeChatTaskListPredecessors>

function appendedTaskHistory(base: TaskHistory, additions: TaskHistory): TaskHistory {
  let merged: Map<string, NativeChatTaskListPredecessors> | undefined
  function all() {
    if (!merged) {
      merged = new Map(base)
      for (const [id, calls] of additions) {
        merged.set(id, calls)
      }
    }
    return merged
  }
  return {
    get: (id) => additions.get(id) ?? base.get(id),
    has: (id) => additions.has(id) || base.has(id),
    get size() {
      return all().size
    },
    keys: () => all().keys(),
    values: () => all().values(),
    entries: () => all().entries(),
    [Symbol.iterator]: () => all().entries(),
    forEach(callback, thisArg) {
      all().forEach((value, id) => callback.call(thisArg, value, id, this))
    }
  }
}

const MAX_APPENDED_MESSAGES = 128

export function createNativeChatTaskListHistory() {
  let base: ReturnType<typeof taskHistory> | undefined
  return (messages: readonly NativeChatMessage[]): TaskHistory => {
    if (messages.length <= MAX_APPENDED_MESSAGES) {
      base = undefined
      return nativeChatTaskListPredecessors(messages)
    }
    if (base) {
      const start = base.messages.length
      if (messages.length > start && messages.length - start <= MAX_APPENDED_MESSAGES) {
        let index = 0
        while (index < start && messages[index] === base.messages[index]) {
          index++
        }
        if (index === start) {
          const appended = taskHistory(messages, start, base.previous)
          return appendedTaskHistory(base.history, appended.history)
        }
      }
    }
    base = taskHistory(messages)
    return base.history
  }
}

export function buildNativeChatTaskListRows(
  blocks: readonly NativeChatBlock[],
  predecessors: NativeChatTaskListPredecessors = {}
): {
  rows: Map<NativeChatBlock, NativeChatTaskListRow>
  consumedResults: Set<NativeChatBlock>
} {
  const rows = new Map<NativeChatBlock, NativeChatTaskListRow>()
  const consumedResults = new Set<NativeChatBlock>()
  if (!blocks.some(callsTaskList)) {
    return { rows, consumedResults }
  }
  const previous = new Map<NativeChatTaskListTool, NativeChatTaskList>()
  for (const call of Object.values(predecessors)) {
    if (!call) {
      continue
    }
    const tool = nativeChatTaskListTool(call.name)
    const list = taskListFromCall(call)
    if (tool && list) {
      previous.set(tool, list)
    }
  }
  for (const { call, result } of pairToolBlocks(blocks)) {
    if (!call || result?.isError) {
      continue
    }
    const tool = nativeChatTaskListTool(call.name)
    const list = tool && taskListFromCall(call)
    if (!tool || !list) {
      continue
    }
    rows.set(call, { list, previous: previous.get(tool) })
    previous.set(tool, list)
    if (result) {
      consumedResults.add(result)
    }
  }
  return { rows, consumedResults }
}
