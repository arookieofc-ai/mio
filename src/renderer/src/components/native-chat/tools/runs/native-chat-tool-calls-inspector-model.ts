import {
  isToolCallBlock,
  type NativeChatBlock,
  type NativeChatToolCallBlock,
  type NativeChatToolResultBlock
} from '../../../../../../shared/native-chat/native-chat-types'
import { agentJournalToolCallLifecycle } from '../../../../../../shared/agent-session/journal/agent-journal-tool-call-lifecycle'
import { compareBaseSensitivityLocaleText } from '../../../../../../shared/i18n/locale-text-collators'
import { pairNativeChatToolResults } from '../../../../../../shared/native-chat/tools/native-chat-tool-pairing'
import { nativeChatToolLineIdentity } from '../../../../../../shared/native-chat/tools/native-chat-tool-line-identity'
import {
  nativeChatToolCategory,
  type NativeChatToolCategory
} from '../../../../../../shared/native-chat/tools/native-chat-tool-icon'
import {
  mcpToolIdentity,
  type NativeChatMcpIdentity
} from '../../../../../../shared/native-chat/tools/native-chat-tool-identity'
import {
  formatToolInput,
  truncateToolDetail
} from '../../../../../../shared/native-chat/tools/native-chat-tool-summary'

export const NATIVE_CHAT_TOOL_CALLS_INSPECTOR_FILTERS = [
  'all',
  'failed',
  'mcp',
  'files',
  'commands'
] as const

export type NativeChatToolCallsInspectorFilter =
  (typeof NATIVE_CHAT_TOOL_CALLS_INSPECTOR_FILTERS)[number]

export type NativeChatToolCallsInspectorSort = 'order' | 'name' | 'status' | 'duration'
export type NativeChatToolCallsInspectorDirection = 'asc' | 'desc'
export type NativeChatToolCallsInspectorStatus =
  | 'running'
  | 'completed'
  | 'failed'
  | 'interrupted'
  | 'unknown'
export type NativeChatToolCallsInspectorKind = 'mcp' | 'files' | 'commands' | 'other'

export type NativeChatToolCallsInspectorEntry = {
  id: string
  order: number
  /** Provider call name, kept for search. */
  name: string
  displayName: string
  mcpIdentity?: NativeChatMcpIdentity
  kind: NativeChatToolCallsInspectorKind
  status: NativeChatToolCallsInspectorStatus
  /** Only an observation the provider reported; null stays unrecorded. */
  durationMs: number | null
  inputText: string
  copyInput: string
  outputText: string | null
  copyOutput: string | null
  outputIsError: boolean
  /** Provider-reported retry attempt, when one exists. */
  attempt: number | null
}

export type NativeChatToolCallsInspectorCounts = Record<NativeChatToolCallsInspectorFilter, number>

function inspectorKind(category: NativeChatToolCategory | null): NativeChatToolCallsInspectorKind {
  if (category === 'mcpToolCall') {
    return 'mcp'
  }
  if (category === 'read' || category === 'fileChange' || category === 'listFiles') {
    return 'files'
  }
  return category === 'unknown' || category === 'browser' ? 'commands' : 'other'
}

/** Match the transcript row: a stopped call is interrupted, never failed. */
function inspectorStatus(
  call: NativeChatToolCallBlock,
  result: NativeChatToolResultBlock | undefined
): NativeChatToolCallsInspectorStatus {
  const lifecycle = agentJournalToolCallLifecycle(call)
  if (lifecycle === 'interrupted') {
    return 'interrupted'
  }
  if (lifecycle === 'failed' || result?.isError === true) {
    return 'failed'
  }
  if (lifecycle === 'running') {
    return 'running'
  }
  if (lifecycle === 'completed') {
    return 'completed'
  }
  return result === undefined ? 'unknown' : 'completed'
}

/** The provider's retry count is optional on the wire, so read it without widening the shared block type. */
function reportedAttempt(call: NativeChatToolCallBlock): number | null {
  if (!('attempt' in call)) {
    return null
  }
  const { attempt } = call
  return typeof attempt === 'number' && Number.isSafeInteger(attempt) && attempt > 0
    ? attempt
    : null
}

function reportedDuration(call: NativeChatToolCallBlock): number | null {
  const { durationMs } = call
  return typeof durationMs === 'number' && Number.isFinite(durationMs) && durationMs >= 0
    ? durationMs
    : null
}

/** One read-only row per call; a lone result without a call is not a call. */
export function buildNativeChatToolCallsInspectorEntries(
  blocks: readonly NativeChatBlock[]
): NativeChatToolCallsInspectorEntry[] {
  const { resultByCall } = pairNativeChatToolResults(blocks)
  const seen = new Map<string, number>()
  const entries: NativeChatToolCallsInspectorEntry[] = []
  for (const block of blocks) {
    if (!isToolCallBlock(block)) {
      continue
    }
    const result = resultByCall.get(block)
    const identity = mcpToolIdentity(block.name, block.mcpIdentity)
    const input = formatToolInput(block.input)
    const output = result?.output ?? null
    entries.push({
      id: nativeChatToolLineIdentity(block, seen),
      order: entries.length,
      name: block.name,
      displayName: identity ? `${identity.server} / ${identity.tool}` : block.name,
      ...(block.mcpIdentity === undefined ? {} : { mcpIdentity: block.mcpIdentity }),
      kind: inspectorKind(nativeChatToolCategory(block.name, block.mcpIdentity, block.input)),
      status: inspectorStatus(block, result),
      durationMs: reportedDuration(block),
      inputText: truncateToolDetail(input),
      copyInput: input,
      outputText: output === null ? null : truncateToolDetail(output),
      copyOutput: output,
      outputIsError: result?.isError === true,
      attempt: reportedAttempt(block)
    })
  }
  return entries
}

export function nativeChatToolCallsInspectorCounts(
  entries: readonly NativeChatToolCallsInspectorEntry[]
): NativeChatToolCallsInspectorCounts {
  const counts: NativeChatToolCallsInspectorCounts = {
    all: entries.length,
    failed: 0,
    mcp: 0,
    files: 0,
    commands: 0
  }
  for (const entry of entries) {
    if (entry.status === 'failed') {
      counts.failed += 1
    }
    if (entry.kind === 'mcp') {
      counts.mcp += 1
    } else if (entry.kind === 'files') {
      counts.files += 1
    } else if (entry.kind === 'commands') {
      counts.commands += 1
    }
  }
  return counts
}

function matchesFilter(
  entry: NativeChatToolCallsInspectorEntry,
  filter: NativeChatToolCallsInspectorFilter
): boolean {
  switch (filter) {
    case 'failed':
      return entry.status === 'failed'
    case 'mcp':
      return entry.kind === 'mcp'
    case 'files':
      return entry.kind === 'files'
    case 'commands':
      return entry.kind === 'commands'
    case 'all':
      return true
  }
}

function matchesQuery(entry: NativeChatToolCallsInspectorEntry, query: string): boolean {
  if (query === '') {
    return true
  }
  return [entry.name, entry.displayName, entry.inputText, entry.outputText ?? '']
    .join('\n')
    .toLowerCase()
    .includes(query)
}

export function filterNativeChatToolCallsInspectorEntries(
  entries: readonly NativeChatToolCallsInspectorEntry[],
  filter: NativeChatToolCallsInspectorFilter,
  query: string
): NativeChatToolCallsInspectorEntry[] {
  const needle = query.trim().toLowerCase()
  return entries.filter((entry) => matchesFilter(entry, filter) && matchesQuery(entry, needle))
}

/** Live and failed rows first; unknown rows last. */
const STATUS_RANK: Record<NativeChatToolCallsInspectorStatus, number> = {
  running: 0,
  failed: 1,
  interrupted: 2,
  completed: 3,
  unknown: 4
}

function compareEntries(
  a: NativeChatToolCallsInspectorEntry,
  b: NativeChatToolCallsInspectorEntry,
  sort: NativeChatToolCallsInspectorSort,
  direction: NativeChatToolCallsInspectorDirection
): number {
  const sign = direction === 'asc' ? 1 : -1
  if (sort === 'order') {
    return (a.order - b.order) * sign
  }
  let compared = 0
  if (sort === 'name') {
    compared = compareBaseSensitivityLocaleText(a.displayName, b.displayName)
  } else if (sort === 'status') {
    compared = STATUS_RANK[a.status] - STATUS_RANK[b.status]
  } else if (sort === 'duration') {
    // An unrecorded duration is never invented and never sorts as zero.
    if (a.durationMs === null || b.durationMs === null) {
      return a.durationMs === null ? (b.durationMs === null ? a.order - b.order : 1) : -1
    }
    compared = a.durationMs - b.durationMs
  }
  return compared === 0 ? a.order - b.order : compared * sign
}

export function sortNativeChatToolCallsInspectorEntries(
  entries: readonly NativeChatToolCallsInspectorEntry[],
  sort: NativeChatToolCallsInspectorSort,
  direction: NativeChatToolCallsInspectorDirection
): NativeChatToolCallsInspectorEntry[] {
  return [...entries].sort((a, b) => compareEntries(a, b, sort, direction))
}

/** Drop a selection the active filter no longer draws. */
export function resolveNativeChatToolCallsInspectorSelection(
  selectedId: string | null,
  visible: readonly NativeChatToolCallsInspectorEntry[]
): string | null {
  return selectedId !== null && visible.some((entry) => entry.id === selectedId) ? selectedId : null
}
