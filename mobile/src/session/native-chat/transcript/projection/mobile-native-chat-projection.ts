import type { AgentType } from '../../../../../../src/shared/agent-status/contracts/agent-status-types'
import type { NativeChatMessage } from '../../../../../../src/shared/native-chat/native-chat-types'
import { mobileNativeChatMessagePositions } from './mobile-native-chat-message-positions'
import { foldSubagentItems } from '../../../../../../src/shared/native-chat/transcript/subagents/native-chat-subagent-items'
import {
  normalizeImageTranscriptMessages,
  normalizeImageTranscriptUnit
} from '../../../../../../src/shared/native-chat/transcript/images/native-chat-image-transcript-markers'
import {
  finishMobileNativeChatMessages,
  foldMobileNativeChatMessages
} from './mobile-native-chat-render-data'
import {
  mobileNativeChatFoldKinds,
  prepareMobileNativeChatSources,
  type MobileNativeChatSources
} from './mobile-native-chat-projection-sources'
import { projectMobileNativeChatTail } from './mobile-native-chat-projection-tail'
import {
  buildNativeChatFoldUnits,
  type NativeChatFoldUnit as Unit
} from '../../../../../../src/shared/native-chat/transcript/folding/native-chat-fold-units'

type ImageUnit = { sources: readonly NativeChatMessage[]; rows: NativeChatMessage[] }
export type MobileNativeChatProjection = MobileNativeChatSources & {
  input: readonly NativeChatMessage[]
  agent: AgentType
  images: readonly ImageUnit[]
  units: readonly Unit[]
  rows: NativeChatMessage[]
}

function projectImages(harness: NativeChatMessage[], previous?: MobileNativeChatProjection) {
  const images: ImageUnit[] = []
  const oldImages = previous?.images.length
    ? new Map(previous.images.map((unit) => [unit.sources[0]!, unit]))
    : undefined
  const rows = normalizeImageTranscriptMessages(harness, (members) => {
    const held = oldImages?.get(members[0]!)
    const unit =
      held &&
      held.sources.length === members.length &&
      held.sources.every((source, index) => source === members[index])
        ? held
        : { sources: members, rows: normalizeImageTranscriptUnit(members) }
    images.push(unit)
    return unit.rows
  })
  return { images, rows }
}

/** One disposable generation; unchanged history contributes references, never semantic replay. */
export function projectMobileNativeChatMessages(
  input: readonly NativeChatMessage[],
  agent: AgentType,
  previous?: MobileNativeChatProjection
): MobileNativeChatProjection {
  if (previous && (previous.agent !== agent || previous.positions.size !== previous.input.length)) {
    previous = undefined
  }
  const tail = previous && projectMobileNativeChatTail(input, agent, previous)
  if (tail) {
    return tail
  }
  const positions = mobileNativeChatMessagePositions(input)
  if (positions.size !== input.length) {
    return {
      input,
      agent,
      positions,
      sources: [],
      images: [],
      units: [],
      rows: foldMobileNativeChatMessages(input, agent)
    }
  }
  if (previous) {
    const survivors = [...previous.positions.keys()].filter((id) => positions.has(id))
    let cursor = 0
    if (input.some((row) => previous!.positions.has(row.id) && survivors[cursor++] !== row.id)) {
      previous = undefined
    }
  }
  const sources = prepareMobileNativeChatSources(input, positions, agent, previous)
  const harness = sources.flatMap((source) => source.harness ?? [])
  const { images, rows } = projectImages(harness, previous)
  const grouped = foldSubagentItems(rows)
  const kinds = mobileNativeChatFoldKinds(grouped)
  const units = buildNativeChatFoldUnits(
    grouped,
    kinds,
    new Map(previous?.units.map((unit) => [unit.sources[0]!.id, unit])),
    finishMobileNativeChatMessages
  )
  const unchanged =
    previous &&
    units.length === previous.units.length &&
    units.every((unit, index) => unit === previous!.units[index])
  return {
    input,
    agent,
    positions,
    sources,
    images,
    units,
    rows: previous && unchanged ? previous.rows : units.flatMap((unit) => unit.rows)
  }
}
