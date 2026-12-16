import { useEffect, useMemo, useState } from 'react'
import { agentJournalItemSubagentId } from '../../../../../../shared/agent-session/journal/agent-session-journal-producer'
import type { NativeChatMessage } from '../../../../../../shared/native-chat/native-chat-types'
import type { NativeChatSubagentRow } from '../../../../../../shared/native-chat/transcript/native-chat-transcript-projection'
import { nativeChatRowsInTranscriptOrder } from '../../subagents/native-chat-subagent-scope'
import {
  computeIncrementalNativeChatTurnDiffs,
  type NativeChatTurnDiff,
  type NativeChatTurnDiffIncrementalCache
} from '../../../../../../shared/native-chat/tools/native-chat-turn-diffs'
import type { NativeChatTurnRows } from '../../conversation/slots/use-native-chat-turn-membership'
import type { NativeChatFileLinkContext } from '../../links/actions/native-chat-file-link-context'
import { createNativeChatFileHref } from '../../../../../../shared/native-chat/file-access/native-chat-href-routing'
import { resolveNativeChatFileLink } from '../../links/actions/native-chat-file-link'
import {
  publishChatTurnDiffs,
  type ChatTurnDiffTurnMeta
} from '@/store/native-chat/chat-turn-diffs-store'

export type NativeChatTurnDiffSource = {
  tabId: string
  sessionId: string | null
  worktreeId: string | null
  fileLinkContext: NativeChatFileLinkContext | null
  resetKey?: string
}

export type NativeChatTurnDiffState = {
  turnDiffs: ReadonlyMap<string, NativeChatTurnDiff>
  turnMetaByKey: ReadonlyMap<string, ChatTurnDiffTurnMeta>
}

const NO_TURN_DIFFS: ReadonlyMap<string, NativeChatTurnDiff> = new Map()
const NO_TURN_META: ReadonlyMap<string, ChatTurnDiffTurnMeta> = new Map()
const EMPTY_TURN_DIFF_STATE: NativeChatTurnDiffState = {
  turnDiffs: NO_TURN_DIFFS,
  turnMetaByKey: NO_TURN_META
}

const MAX_PROMPT_PREVIEW_CHARS = 80

function extractPromptPreview(message: NativeChatMessage): string | undefined {
  if (message.role !== 'user') {
    return undefined
  }
  for (const block of message.blocks) {
    if (block.type !== 'text') {
      continue
    }
    const text = block.text.trimStart()
    const end = text.indexOf('\n')
    const line = (end === -1 ? text : text.slice(0, end)).trimEnd()
    if (!line) {
      continue
    }
    return line.length > MAX_PROMPT_PREVIEW_CHARS
      ? `${line.slice(0, MAX_PROMPT_PREVIEW_CHARS - 1)}…`
      : line
  }
  return undefined
}

function buildSubagentSectionsMap(
  subagentRows: readonly NativeChatSubagentRow[]
): ReadonlyMap<string, readonly string[]> | undefined {
  if (subagentRows.length === 0) {
    return undefined
  }
  const map = new Map<string, readonly string[]>()
  for (const row of subagentRows) {
    const agentId = agentJournalItemSubagentId(row.message)
    if (agentId) {
      map.set(row.message.id, [agentId])
    }
  }
  return map.size > 0 ? map : undefined
}

function buildTurnMetaByKey(
  messages: readonly NativeChatMessage[],
  turnKeys: readonly (string | undefined)[],
  diffs: ReadonlyMap<string, NativeChatTurnDiff>,
  prevMetaByKey: ReadonlyMap<string, ChatTurnDiffTurnMeta>
): ReadonlyMap<string, ChatTurnDiffTurnMeta> {
  if (diffs.size === 0) {
    return NO_TURN_META
  }
  const turnNumbers = new Map<string, number>()
  const previews = new Map<string, string>()
  const timestamps = new Map<string, number>()
  let nextTurnNumber = 0

  for (let index = 0; index < messages.length; index += 1) {
    const turnKey = turnKeys[index]
    if (!turnKey) {
      continue
    }
    if (!turnNumbers.has(turnKey)) {
      nextTurnNumber += 1
      turnNumbers.set(turnKey, nextTurnNumber)
    }
    if (!diffs.has(turnKey)) {
      continue
    }
    const message = messages[index]!
    if (!timestamps.has(turnKey) && message.timestamp !== null && message.timestamp > 0) {
      timestamps.set(turnKey, message.timestamp)
    }
    if (!previews.has(turnKey)) {
      const preview = extractPromptPreview(message)
      if (preview !== undefined) {
        previews.set(turnKey, preview)
      }
    }
  }

  const nextMeta = new Map<string, ChatTurnDiffTurnMeta>()
  let changed = prevMetaByKey.size !== diffs.size
  for (const turnKey of diffs.keys()) {
    const turnNumber = turnNumbers.get(turnKey) ?? 1
    const promptPreview = previews.get(turnKey)
    const timestamp = timestamps.get(turnKey)
    const prev = prevMetaByKey.get(turnKey)
    if (
      prev &&
      prev.turnNumber === turnNumber &&
      prev.promptPreview === promptPreview &&
      prev.timestamp === timestamp
    ) {
      nextMeta.set(turnKey, prev)
    } else {
      changed = true
      nextMeta.set(turnKey, {
        turnKey,
        turnNumber,
        ...(promptPreview !== undefined ? { promptPreview } : {}),
        ...(timestamp !== undefined ? { timestamp } : {})
      })
    }
  }
  return changed ? nextMeta : prevMetaByKey
}

function createIncrementalTurnDiffReader(): (
  messages: readonly NativeChatMessage[] | null,
  turnKeys: readonly (string | undefined)[] | undefined,
  subagentRows: readonly NativeChatSubagentRow[],
  partialTurnKey: string | undefined,
  fileKey: ((path: string) => string) | undefined
) => NativeChatTurnDiffState {
  let cache: NativeChatTurnDiffIncrementalCache | null = null
  let prevMetaByKey = NO_TURN_META
  let prevResult = EMPTY_TURN_DIFF_STATE

  return (messages, turnKeys, subagentRows, partialTurnKey, fileKey) => {
    if (!messages || !turnKeys) {
      cache = null
      prevMetaByKey = NO_TURN_META
      prevResult = EMPTY_TURN_DIFF_STATE
      return EMPTY_TURN_DIFF_STATE
    }
    const subagentSectionsOf = buildSubagentSectionsMap(subagentRows)
    const merged = nativeChatRowsInTranscriptOrder(messages, turnKeys, subagentRows)
    const next = computeIncrementalNativeChatTurnDiffs(
      cache,
      merged.messages,
      merged.turnKeys,
      subagentSectionsOf,
      partialTurnKey,
      fileKey
    )
    cache = next.cache

    const turnMetaByKey = buildTurnMetaByKey(
      merged.messages,
      merged.turnKeys,
      next.diffs,
      prevMetaByKey
    )
    prevMetaByKey = turnMetaByKey

    if (prevResult.turnDiffs === next.diffs && prevResult.turnMetaByKey === turnMetaByKey) {
      return prevResult
    }
    prevResult = {
      turnDiffs: next.diffs,
      turnMetaByKey
    }
    return prevResult
  }
}

/** Incrementally derive per-turn file changes and lightweight key/meta sets for transcripts and the sidebar store. */
export function useNativeChatTurnDiffs(
  turns: NativeChatTurnRows | null,
  subagentRows: readonly NativeChatSubagentRow[],
  fileLinkContext: NativeChatFileLinkContext | null = null
): NativeChatTurnDiffState {
  // Edits never live in reply text, so a reply that only streams leaves totals and references stable.
  const messages = turns ? (turns.structureMessages ?? turns.messages) : null
  const turnKeys = turns?.turnKeys
  const partialTurnKey = turns?.partialTurnKey
  const [readTurnDiffs] = useState(createIncrementalTurnDiffReader)
  // Key a file by the path its row opens, so a relative and an absolute spelling share one row and one deleted state.
  const fileKey = useMemo(() => {
    if (!fileLinkContext) {
      return undefined
    }
    const resolved = new Map<string, string>()
    return (path: string): string => {
      let key = resolved.get(path)
      if (key === undefined) {
        key =
          resolveNativeChatFileLink(createNativeChatFileHref(path, 'literal'), fileLinkContext)
            ?.absolutePath ?? path
        resolved.set(path, key)
      }
      return key
    }
  }, [fileLinkContext])
  return useMemo(
    () => readTurnDiffs(messages, turnKeys, subagentRows, partialTurnKey, fileKey),
    [fileKey, messages, partialTurnKey, readTurnDiffs, subagentRows, turnKeys]
  )
}

export function usePublishNativeChatTurnDiffs(
  source: NativeChatTurnDiffSource | undefined,
  turns: NativeChatTurnRows | null,
  rows: readonly NativeChatSubagentRow[],
  latestTurnKey: string | null
): void {
  const state = useNativeChatTurnDiffs(source ? turns : null, rows, source?.fileLinkContext ?? null)
  useEffect(() => {
    if (source) {
      publishChatTurnDiffs({ ...source, ...state, latestTurnKey })
    }
  }, [source, state, latestTurnKey])
}
