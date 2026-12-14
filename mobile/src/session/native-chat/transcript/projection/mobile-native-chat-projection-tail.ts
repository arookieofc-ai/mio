import type { AgentType } from '../../../../../../src/shared/agent-status/contracts/agent-status-types'
import type { NativeChatMessage } from '../../../../../../src/shared/native-chat/native-chat-types'
import {
  noteRevisedInPlace,
  positionsRevisedFrom
} from '../../../../../../src/shared/agent-session/view/revised-in-place-lists'
import { isOrphanRowId } from '../../../../../../src/shared/native-chat/tools/native-chat-folded-tool-results'
import { subagentItemBlock } from '../../../../../../src/shared/native-chat/transcript/subagents/native-chat-subagent-items'
import { mayNeedImageNormalization } from '../../../../../../src/shared/native-chat/transcript/images/native-chat-image-transcript-markers'
import type { MobileNativeChatProjection } from './mobile-native-chat-projection'
import { mobileNativeChatMessagePositions } from './mobile-native-chat-message-positions'
import {
  mobileNativeChatFoldKinds,
  prepareMobileNativeChatSource,
  verifiedMobileNativeChatCommands,
  withMobileNativeChatHarness
} from './mobile-native-chat-projection-sources'
import {
  buildNativeChatFoldUnit,
  groupNativeChatFoldUnitMembers,
  type NativeChatFoldUnit as Unit
} from '../../../../../../src/shared/native-chat/transcript/folding/native-chat-fold-units'
import { finishMobileNativeChatMessages } from './mobile-native-chat-render-data'

// A tail harness row that is its own image unit and no roster member leaves every earlier unit as it was.
function rowStaysInTail(row: NativeChatMessage): boolean {
  return (
    !mayNeedImageNormalization(row) && subagentItemBlock(row) === null && !isOrphanRowId(row.id)
  )
}

/** Streaming replaces the last message or appends one: re-project only the last unit or two, or null for a full pass. */
export function projectMobileNativeChatTail(
  input: readonly NativeChatMessage[],
  agent: AgentType,
  previous: MobileNativeChatProjection
): MobileNativeChatProjection | null {
  const candidate = input.at(-1)
  const kept = input.length - 1
  if (!candidate || (kept !== previous.input.length && kept !== previous.input.length - 1)) {
    return null
  }
  const replaced = previous.input[kept]
  if (replaced ? replaced.id !== candidate.id : previous.positions.has(candidate.id)) {
    return null
  }
  for (const index of positionsRevisedFrom(input, previous.input) ?? previous.input.keys()) {
    if (index < kept && input[index] !== previous.input[index]) {
      return null
    }
  }
  const before = previous.sources[kept]
  const prepared = prepareMobileNativeChatSource(
    candidate,
    verifiedMobileNativeChatCommands(agent),
    before
  )
  if (
    (before?.skill?.role === 'user' || prepared.skill?.role === 'user') &&
    previous.sources.some((source) => source.parentId === candidate.id && source !== before)
  ) {
    return null
  }
  const positions = replaced ? previous.positions : mobileNativeChatMessagePositions(input)
  const sources = previous.sources.slice()
  sources[kept] = prepared
  const source = withMobileNativeChatHarness(prepared, { sources, positions }, agent, before)
  sources[kept] = source
  const oldRow = before?.harness
  const newRow = source.harness
  if ((oldRow && !rowStaysInTail(oldRow)) || (newRow && !rowStaysInTail(newRow))) {
    return null
  }
  // Units start where the scan starts a group, so re-scan from the last head (one earlier if the replaced row was it).
  const headReplaced = oldRow && previous.units.at(-1)?.sources[0] === oldRow
  const from = Math.max(0, previous.units.length - (headReplaced ? 2 : 1))
  const dropped = previous.units.slice(from)
  const rescan = dropped.flatMap((unit) => unit.sources)
  if (oldRow && rescan.pop() !== oldRow) {
    return null
  }
  if (newRow) {
    rescan.push(newRow)
  }
  const kinds = mobileNativeChatFoldKinds(rescan)
  // Orphan names depend on every earlier id, so a re-projected unit with orphans takes the full pass.
  const rebuilt: Unit[] = []
  for (const members of groupNativeChatFoldUnitMembers(rescan, kinds)) {
    const held = previous.units.findLast((unit) => unit.sources[0]!.id === members[0]!.id)
    const unit = buildNativeChatFoldUnit(members, kinds, held, finishMobileNativeChatMessages)
    if (unit !== held && unit.orphans.length > 0) {
      return null
    }
    rebuilt.push(unit)
  }
  const unchanged =
    rebuilt.length === dropped.length && rebuilt.every((unit, index) => unit === dropped[index])
  const keptRows = previous.rows.length - dropped.reduce((sum, unit) => sum + unit.rows.length, 0)
  const units = previous.units.slice()
  units.splice(from, dropped.length, ...rebuilt)
  const rows = unchanged ? previous.rows : previous.rows.slice()
  if (!unchanged) {
    let position = keptRows
    const revised: number[] = []
    for (const unit of rebuilt) {
      for (const row of unit.rows) {
        if (row !== rows[position]) {
          rows[position] = row
          revised.push(position)
        }
        position++
      }
    }
    rows.length = position
    noteRevisedInPlace(rows, previous.rows, revised)
  }
  return {
    input,
    agent,
    positions,
    sources,
    images: previous.images,
    units,
    rows
  }
}
