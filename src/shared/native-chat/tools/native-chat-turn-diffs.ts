import type { NativeChatEditFile } from './native-chat-edit-model'
import type {
  NativeChatMessage,
  NativeChatToolCallBlock,
  NativeChatToolResultBlock
} from '../native-chat-types'
import { buildEditSummaries, normalizedToolEditFiles } from './native-chat-edit-cards'
import { companionDiffFiles } from './native-chat-companion-diff'

export type NativeChatDiffTarget = {
  messageId: string
  editKey: string
  fileIndex: number
  /** The subagent sections the row sits in, outermost first, which a reveal opens. */
  subagentSections?: readonly string[]
}

export type NativeChatDiffReveal = NativeChatDiffTarget & { requestId: number }

export type NativeChatTurnDiffEdit = {
  call: NativeChatToolCallBlock
  result: NativeChatToolResultBlock | undefined
  fileIndex: number
  target: NativeChatDiffTarget
  order: number
}

export type NativeChatTurnDiffFile = {
  path: string
  added: number
  removed: number
  truncated: boolean
  /** The turn's last edit removed the file, so there is nothing left to open. */
  deleted: boolean
  target: NativeChatDiffTarget
  edits: NativeChatTurnDiffEdit[]
}

export type NativeChatTurnDiff = {
  files: NativeChatTurnDiffFile[]
  added: number
  removed: number
  truncated: boolean
}

const identityFileKey = (path: string): string => path

/** Resolve a patch only when its inline card is opened. */
export function nativeChatTurnDiffEditFile(
  edit: NativeChatTurnDiffEdit
): NativeChatEditFile | undefined {
  return normalizedToolEditFiles(edit.call, edit.result)?.[edit.fileIndex]
}

export function nativeChatTurnDiffs(
  messages: readonly NativeChatMessage[],
  turnKeys: readonly (string | undefined)[],
  subagentSectionsOf?: ReadonlyMap<string, readonly string[]>,
  /** A turn only partly loaded, whose totals would read as the whole turn's. */
  partialTurnKey?: string,
  /** One key per file however an edit spells its path (relative or absolute); the raw path without it. */
  fileKey: (path: string) => string = identityFileKey
): Map<string, NativeChatTurnDiff> {
  const turns = new Map<string, Map<string, NativeChatTurnDiffFile>>()
  const calledFiles = companionDiffFiles()
  let editOrder = 0
  for (const [index, message] of messages.entries()) {
    const turnKey = turnKeys[index]
    if (!turnKey) {
      continue
    }
    const sections = subagentSectionsOf?.get(message.id)
    for (const [call, edit] of buildEditSummaries(message.blocks)) {
      let files = turns.get(turnKey)
      if (!files) {
        files = new Map()
        turns.set(turnKey, files)
      }
      for (const [fileIndex, file] of calledFiles.count(call, edit.files, turnKey, fileKey)) {
        const key = fileKey(file.path)
        const oldKey = file.oldPath ? fileKey(file.oldPath) : key
        const previous = files.get(key)
        const renamed = oldKey !== key ? files.get(oldKey) : undefined
        if (renamed) {
          files.delete(oldKey)
        }
        const target: NativeChatDiffTarget = {
          messageId: message.id,
          editKey: edit.key,
          fileIndex,
          ...(sections === undefined ? {} : { subagentSections: sections })
        }
        const entry = previous ??
          renamed ?? {
            path: file.path,
            added: 0,
            removed: 0,
            truncated: false,
            deleted: false,
            target,
            edits: []
          }
        if (renamed && previous) {
          entry.added += renamed.added
          entry.removed += renamed.removed
          entry.truncated ||= renamed.truncated
          entry.edits.push(...renamed.edits)
          entry.edits.sort((left, right) => left.order - right.order)
        }
        entry.path = file.path
        entry.added += file.added
        entry.removed += file.removed
        entry.truncated ||= file.truncated
        entry.deleted = file.changeKind === 'deleted'
        entry.target = target
        entry.edits.push({ call, result: edit.result, fileIndex, target, order: editOrder++ })
        files.set(key, entry)
      }
    }
  }
  return new Map(
    Array.from(turns, ([key, byPath]) => {
      const files = Array.from(byPath.values())
      return [
        key,
        {
          files,
          added: files.reduce((sum, file) => sum + file.added, 0),
          removed: files.reduce((sum, file) => sum + file.removed, 0),
          truncated: key === partialTurnKey || files.some((file) => file.truncated)
        }
      ]
    })
  )
}

export const NATIVE_CHAT_TURN_DIFF_FILE_LIMIT = 20

export type NativeChatTurnDiffSummary = {
  fileCount: number
  added: number
  removed: number
  truncated: boolean
}

function sameSections(
  left: readonly string[] | undefined,
  right: readonly string[] | undefined
): boolean {
  return (
    left === right ||
    (!!left &&
      !!right &&
      left.length === right.length &&
      left.every((section, index) => section === right[index]))
  )
}

/** Compare recorded inputs so unrelated streaming turns do not repaint existing outcome cards. */
export function sameNativeChatTurnDiff(
  left: NativeChatTurnDiff | undefined,
  right: NativeChatTurnDiff | undefined
): boolean {
  return (
    left === right ||
    (!!left &&
      !!right &&
      left.added === right.added &&
      left.removed === right.removed &&
      left.truncated === right.truncated &&
      left.files.length === right.files.length &&
      left.files.every((file, index) => {
        const other = right.files[index]!
        return (
          file.path === other.path &&
          file.added === other.added &&
          file.removed === other.removed &&
          file.truncated === other.truncated &&
          file.edits.length === other.edits.length &&
          file.edits.every((edit, editIndex) => {
            const candidate = other.edits[editIndex]!
            return (
              edit.call === candidate.call &&
              edit.result === candidate.result &&
              edit.fileIndex === candidate.fileIndex &&
              edit.target.messageId === candidate.target.messageId &&
              edit.target.editKey === candidate.target.editKey &&
              sameSections(edit.target.subagentSections, candidate.target.subagentSections)
            )
          })
        )
      }))
  )
}

type CachedTurnDiffEntry = {
  messages: readonly NativeChatMessage[]
  partial: boolean
  sections: readonly (readonly string[] | undefined)[]
  fileKey: (path: string) => string
  diff: NativeChatTurnDiff | undefined
}

export type NativeChatTurnDiffIncrementalCache = {
  entries: Map<string, CachedTurnDiffEntry>
  diffs: ReadonlyMap<string, NativeChatTurnDiff>
}

function sameTurnInputs(
  cached: CachedTurnDiffEntry,
  messages: readonly NativeChatMessage[],
  partial: boolean,
  sections: readonly (readonly string[] | undefined)[],
  fileKey: (path: string) => string
): boolean {
  if (
    cached.partial !== partial ||
    cached.fileKey !== fileKey ||
    cached.messages.length !== messages.length
  ) {
    return false
  }
  for (let index = 0; index < messages.length; index += 1) {
    if (
      cached.messages[index] !== messages[index] ||
      !sameSections(cached.sections[index], sections[index])
    ) {
      return false
    }
  }
  return true
}

function sameDiffMap(
  left: ReadonlyMap<string, NativeChatTurnDiff>,
  right: ReadonlyMap<string, NativeChatTurnDiff>
): boolean {
  if (left === right) {
    return true
  }
  if (left.size !== right.size) {
    return false
  }
  const leftIter = left.entries()
  const rightIter = right.entries()
  for (const [leftKey, leftDiff] of leftIter) {
    const rightNext = rightIter.next()
    if (rightNext.done || rightNext.value[0] !== leftKey || rightNext.value[1] !== leftDiff) {
      return false
    }
  }
  return true
}

/** Reuse unchanged turns and keep identical references when edits are unchanged across live steps. */
export function computeIncrementalNativeChatTurnDiffs(
  previous: NativeChatTurnDiffIncrementalCache | null,
  messages: readonly NativeChatMessage[],
  turnKeys: readonly (string | undefined)[],
  subagentSectionsOf?: ReadonlyMap<string, readonly string[]>,
  partialTurnKey?: string,
  fileKey: (path: string) => string = identityFileKey
): { cache: NativeChatTurnDiffIncrementalCache; diffs: ReadonlyMap<string, NativeChatTurnDiff> } {
  const bucketed = new Map<
    string,
    { messages: NativeChatMessage[]; sections: (readonly string[] | undefined)[] }
  >()
  for (let index = 0; index < messages.length; index += 1) {
    const turnKey = turnKeys[index]
    if (!turnKey) {
      continue
    }
    const message = messages[index]!
    if (buildEditSummaries(message.blocks).size === 0) {
      continue
    }
    let bucket = bucketed.get(turnKey)
    if (!bucket) {
      bucket = { messages: [], sections: [] }
      bucketed.set(turnKey, bucket)
    }
    bucket.messages.push(message)
    bucket.sections.push(subagentSectionsOf?.get(message.id))
  }

  const nextEntries = new Map<string, CachedTurnDiffEntry>()
  const nextDiffsMap = new Map<string, NativeChatTurnDiff>()

  for (let index = 0; index < turnKeys.length && nextEntries.size < bucketed.size; index++) {
    const turnKey = turnKeys[index]
    if (!turnKey || (index > 0 && turnKey === turnKeys[index - 1])) {
      continue
    }
    const bucket = bucketed.get(turnKey)
    if (!bucket || nextEntries.has(turnKey)) {
      continue
    }
    const partial = turnKey === partialTurnKey
    const cached = previous?.entries.get(turnKey)
    let diff: NativeChatTurnDiff | undefined
    if (cached && sameTurnInputs(cached, bucket.messages, partial, bucket.sections, fileKey)) {
      diff = cached.diff
    } else {
      const computed = nativeChatTurnDiffs(
        bucket.messages,
        bucket.messages.map(() => turnKey),
        subagentSectionsOf,
        partialTurnKey,
        fileKey
      ).get(turnKey)
      diff =
        cached?.diff && computed && sameNativeChatTurnDiff(cached.diff, computed)
          ? cached.diff
          : computed
    }
    nextEntries.set(turnKey, { ...bucket, partial, fileKey, diff })
    if (diff) {
      nextDiffsMap.set(turnKey, diff)
    }
  }

  const diffs =
    previous && sameDiffMap(previous.diffs, nextDiffsMap) ? previous.diffs : nextDiffsMap
  return { cache: { entries: nextEntries, diffs }, diffs }
}
