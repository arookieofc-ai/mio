import type { AgentType } from '../../../../../../src/shared/agent-status/contracts/agent-status-types'
import type { NativeChatMessage } from '../../../../../../src/shared/native-chat/native-chat-types'
import { getVerifiedNativeChatCommands } from '../../../../../../src/shared/native-chat/input/commands/native-chat-agent-profiles'
import { surfaceSkillInvocationUserTurns } from '../../../../../../src/shared/native-chat/transcript/messages/native-chat-command-envelope'
import {
  nativeChatCommandName,
  nativeChatCommandOutputParentId,
  surfaceNativeChatCommandOutputs
} from '../../../../../../src/shared/native-chat/tools/native-chat-command-output'
import { isMobileNativeChatSource } from './mobile-native-chat-render-data'
import {
  nativeChatToolFoldKind,
  type NativeChatToolFoldKind
} from '../../../../../../src/shared/native-chat/tools/native-chat-tool-fold'

type Source = {
  raw: NativeChatMessage
  skill?: NativeChatMessage
  parentId?: string | null
  parentCommand?: string | null
  harness?: NativeChatMessage
}

export type MobileNativeChatSources = {
  positions: ReadonlyMap<string, number>
  sources: readonly Source[]
}

function sourceById(index: MobileNativeChatSources, id: string): Source | undefined {
  const position = index.positions.get(id)
  return position === undefined ? undefined : index.sources[position]
}

const foldKinds = new WeakMap<NativeChatMessage, NativeChatToolFoldKind>()

export function mobileNativeChatFoldKinds(rows: readonly NativeChatMessage[]) {
  const kinds = new Map<NativeChatMessage, NativeChatToolFoldKind>()
  for (const row of rows) {
    if (row.blocks.length === 1 && row.blocks[0]?.type === 'text') {
      kinds.set(row, nativeChatToolFoldKind(row))
      continue
    }
    let kind = foldKinds.get(row)
    if (!kind) {
      kind = nativeChatToolFoldKind(row)
      foldKinds.set(row, kind)
    }
    kinds.set(row, kind)
  }
  return kinds
}

type JournalPosition = NonNullable<NativeChatMessage['journalPosition']>

function samePosition(left: JournalPosition, right: JournalPosition): boolean {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Own enumerable keys are used only to compare the same fields on both positions.
  const keys = Object.keys(left) as (keyof JournalPosition)[]
  return (
    keys.length === Object.keys(right).length &&
    keys.every((key) => Object.hasOwn(right, key) && Object.is(left[key], right[key]))
  )
}

function sameSource(left: NativeChatMessage, right: NativeChatMessage): boolean {
  if (left === right) {
    return true
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Own enumerable keys are used only to compare the same fields on both messages.
  const keys = Object.keys(left) as (keyof NativeChatMessage)[]
  return (
    keys.length === Object.keys(right).length &&
    keys.every((key) => {
      if (!Object.hasOwn(right, key)) {
        return false
      }
      if (key === 'journalPosition' || key === 'foldedJournalPosition') {
        const a = left[key],
          b = right[key]
        return Object.is(a, b) || (a != null && b != null && samePosition(a, b))
      }
      return Object.is(left[key], right[key])
    })
  )
}

export function prepareMobileNativeChatSource(
  candidate: NativeChatMessage,
  commands: ReadonlySet<string>,
  before: Source | undefined
): Source {
  if (before && sameSource(before.raw, candidate)) {
    return before
  }
  if (!isMobileNativeChatSource(candidate)) {
    return { raw: candidate }
  }
  const skill =
    candidate.role === 'user'
      ? surfaceSkillInvocationUserTurns([candidate], commands)[0]!
      : candidate
  const parentId = nativeChatCommandOutputParentId(skill)
  if (parentId === null) {
    return { raw: candidate, skill, parentId, parentCommand: null, harness: skill }
  }
  return { raw: candidate, skill, parentId }
}

export function withMobileNativeChatHarness(
  source: Source,
  index: MobileNativeChatSources,
  agent: AgentType,
  before: Source | undefined
): Source {
  if (!source.skill || source.parentId == null) {
    return source
  }
  const parent = sourceById(index, source.parentId)
  const parentCommand = parent?.skill ? nativeChatCommandName(parent.skill) : null
  if (before?.skill === source.skill && before.parentCommand === parentCommand) {
    return source
  }
  const context =
    parent?.skill && parent.skill !== source.skill ? [source.skill, parent.skill] : [source.skill]
  return { ...source, parentCommand, harness: surfaceNativeChatCommandOutputs(context, agent)[0]! }
}

export function verifiedMobileNativeChatCommands(agent: AgentType): Set<string> {
  return new Set(getVerifiedNativeChatCommands(agent).map((command) => command.name))
}

export function prepareMobileNativeChatSources(
  input: readonly NativeChatMessage[],
  positions: ReadonlyMap<string, number>,
  agent: AgentType,
  previous?: MobileNativeChatSources
): Source[] {
  const commands = verifiedMobileNativeChatCommands(agent)
  const sources = input.map((candidate) =>
    prepareMobileNativeChatSource(
      candidate,
      commands,
      previous && sourceById(previous, candidate.id)
    )
  )
  const index = { sources, positions }
  for (const [position, source] of sources.entries()) {
    sources[position] = withMobileNativeChatHarness(
      source,
      index,
      agent,
      previous && sourceById(previous, source.raw.id)
    )
  }
  return sources
}
