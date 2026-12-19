type Lines = readonly string[]
type LineChange = { count: number; added: boolean; removed: boolean }

type PreferRemoval = (originalIndex: number, modifiedIndex: number) => boolean

const MAX_TRACE_EDITS = 64
const LINE_BUCKETS = 64

export function splitDiffLines(content = '', limit = Infinity): string[] {
  if (limit < Infinity || content.includes('\r')) {
    const lines: string[] = []
    let start = 0
    while (start < content.length && lines.length < limit) {
      const end = content.indexOf('\n', start)
      if (end === -1) {
        lines.push(content.slice(start))
        break
      }
      lines.push(content.slice(start, content.charCodeAt(end - 1) === 13 ? end - 1 : end))
      start = end + 1
    }
    return lines
  }
  const lines = content.split('\n')
  if (lines.at(-1) === '') {
    lines.pop()
  }
  return lines
}

function lineBucket(line: string): number {
  return (line.length ^ line.charCodeAt(Math.floor(line.length / 3))) & (LINE_BUCKETS - 1)
}

export function exceedsLineEditBudget(
  original: Lines,
  modified: Lines,
  budget: number,
  start = 0
): boolean {
  if (Math.abs(original.length - modified.length) > budget) {
    return true
  }
  if (original.length + modified.length - start * 2 <= budget) {
    return false
  }
  const counts = new Int32Array(LINE_BUCKETS)
  for (let index = start; index < original.length; index++) {
    const bucket = lineBucket(original[index]!)
    counts[bucket] = counts[bucket]! + 1
  }
  for (let index = start; index < modified.length; index++) {
    const bucket = lineBucket(modified[index]!)
    counts[bucket] = counts[bucket]! - 1
  }
  let edits = 0
  for (const count of counts) {
    edits += Math.abs(count)
  }
  return edits > budget
}

function hasNearbyShift(original: Lines, modified: Lines, start: number) {
  const end = Math.min(original.length, start + MAX_TRACE_EDITS / 2 + 1)
  for (let index = start + 1; index < end; index++) {
    if (original[index] === modified[start] || modified[index] === original[start]) {
      return true
    }
  }
  return false
}

function chooseRemovalOrder(
  original: Lines,
  modified: Lines,
  start: number
): PreferRemoval | undefined {
  const difference = original.length - modified.length
  const maxRemovals = Math.floor((MAX_TRACE_EDITS + difference) / 2)
  const maxAdditions = Math.floor((MAX_TRACE_EDITS - difference) / 2)
  let traceLimit = Math.abs(difference) <= MAX_TRACE_EDITS ? MAX_TRACE_EDITS : -1
  let checkOrder = Math.min(original.length, modified.length) - start >= MAX_TRACE_EDITS
  const probeAfter = difference === 0 ? MAX_TRACE_EDITS / 4 : MAX_TRACE_EDITS / 2
  const trace: number[][] = []
  for (let distance = 0; ; distance++) {
    const exhausted = distance > traceLimit
    if (
      checkOrder &&
      (exhausted ||
        (distance === probeAfter + 1 &&
          trace[0]![0]! - start > MAX_TRACE_EDITS &&
          (difference !== 0 || !hasNearbyShift(original, modified, start))))
    ) {
      checkOrder = false
      const latest = latestOrderedMatches(original, modified, start)
      if (latest) {
        return latest[0] === original.length
          ? undefined
          : (oldIndex, newIndex) => oldIndex < latest[newIndex - start]!
      }
    }
    if (exhausted) {
      return preferRemovalFromLcs(original, modified, start)
    }
    const previous = trace[distance - 1]
    const earliest: number[] = []
    const previousStart = Math.max(0, distance - 1 - maxAdditions)
    const firstRemoval = Math.max(0, distance - maxAdditions)
    const lastRemoval = Math.min(distance, maxRemovals)
    for (let removals = firstRemoval; removals <= lastRemoval; removals++) {
      const additions = distance - removals
      const previousIndex = removals - previousStart
      let oldIndex = Math.min(
        removals > 0 ? previous![previousIndex - 1]! - 1 : original.length,
        additions > 0 ? previous![previousIndex]! : original.length
      )
      let newIndex = oldIndex - difference + removals - additions
      while (
        oldIndex > start &&
        newIndex > start &&
        original[oldIndex - 1] === modified[newIndex - 1]
      ) {
        oldIndex--
        newIndex--
      }
      if (oldIndex === newIndex && oldIndex <= start) {
        let remainingRemovals = removals
        return (index) => {
          const reachable = trace.pop()!
          const offset = Math.max(0, trace.length - maxAdditions)
          if (remainingRemovals > 0 && reachable[remainingRemovals - 1 - offset]! <= index + 1) {
            remainingRemovals--
            return true
          }
          return false
        }
      }
      earliest.push(oldIndex)
    }
    if (distance === MAX_TRACE_EDITS / 2 && Math.abs(difference) <= distance) {
      const removals = distance / 2
      const matched = original.length - earliest[removals - firstRemoval]! - removals
      if (matched < distance && exceedsLineEditBudget(original, modified, MAX_TRACE_EDITS, start)) {
        traceLimit = distance
      }
    }
    trace.push(earliest)
  }
}

function latestOrderedMatches(original: Lines, modified: Lines, start: number) {
  const present = new Uint8Array(LINE_BUCKETS)
  for (let index = start; index < original.length; index++) {
    present[lineBucket(original[index]!)] = 1
  }
  const latest = new Uint32Array(modified.length - start)
  let cursor = original.length
  for (let index = modified.length - 1; index >= start; index--) {
    const line = modified[index]!
    if (present[lineBucket(line)]) {
      do {
        cursor--
      } while (cursor >= start && original[cursor] !== line)
      if (cursor < start) {
        return undefined
      }
    }
    latest[index - start] = cursor
  }
  return latest
}

function preferRemovalFromLcs(
  original: Lines,
  modified: Lines,
  start: number
): PreferRemoval | undefined {
  const words = Math.ceil((original.length - start) / 32)
  const shorter = original.length < modified.length ? original : modified
  const longer = shorter === original ? modified : original
  const offsets = new Map<string, number>()
  for (let index = start; index < shorter.length; index++) {
    const line = shorter[index]!
    if (!offsets.has(line)) {
      offsets.set(line, (offsets.size + 1) * words)
    }
  }
  let firstMatch = start
  while (firstMatch < longer.length && !offsets.has(longer[firstMatch]!)) {
    firstMatch++
  }
  if (firstMatch === longer.length) {
    return undefined
  }
  const matches = new Uint32Array((offsets.size + 1) * words)
  for (let index = start; index < original.length; index++) {
    const offset = offsets.get(original[index]!)
    if (offset !== undefined) {
      const bit = original.length - index - 1
      const word = offset + (bit >>> 5)
      matches[word] = matches[word]! | (1 << (bit & 31))
    }
  }
  const improvesLcs = new Uint32Array((modified.length - start + 1) * words)
  for (let index = modified.length - 1; index >= start; index--) {
    const row = (index - start) * words
    const mask = offsets.get(modified[index]!) ?? 0
    let carry = 1
    for (let word = 0; word < words; word++) {
      const prior = improvesLcs[row + word + words]!
      const candidates = (prior | matches[mask + word]!) >>> 0
      const difference = candidates - ((prior << 1) >>> 0) - carry
      improvesLcs[row + word] = candidates & ~difference
      carry = (prior >>> 31) + Number(difference < 0)
    }
  }
  return (oldIndex, newIndex) => {
    const bit = original.length - oldIndex - 1
    const word = (newIndex - start) * words + (bit >>> 5)
    return (improvesLcs[word]! & (1 << (bit & 31))) === 0
  }
}

export function buildExactLineChanges(original: Lines, modified: Lines): LineChange[] {
  const changes: LineChange[] = []
  let preferRemoval: PreferRemoval | undefined
  let oldIndex = 0
  let newIndex = 0
  while (oldIndex < original.length && newIndex < modified.length) {
    if (original[oldIndex] === modified[newIndex]) {
      const start = oldIndex
      do {
        oldIndex++
        newIndex++
      } while (
        oldIndex < original.length &&
        newIndex < modified.length &&
        original[oldIndex] === modified[newIndex]
      )
      changes.push({ count: oldIndex - start, added: false, removed: false })
      continue
    }
    preferRemoval ??= chooseRemovalOrder(original, modified, oldIndex)
    if (!preferRemoval) {
      break
    }
    const removed = preferRemoval(oldIndex, newIndex)
    const last = changes.at(-1)
    if (last && (removed ? last.removed : last.added)) {
      last.count++
    } else {
      changes.push({ count: 1, added: !removed, removed })
    }
    if (removed) {
      oldIndex++
    } else {
      newIndex++
    }
  }
  if (oldIndex < original.length) {
    changes.push({ count: original.length - oldIndex, added: false, removed: true })
  }
  if (newIndex < modified.length) {
    changes.push({ count: modified.length - newIndex, added: true, removed: false })
  }
  return changes
}

export function buildPrefixSuffixChanges(
  original: Lines,
  modified: Lines,
  exactMiddleCellLimit = 0
): LineChange[] {
  const shorter = Math.min(original.length, modified.length)
  let prefix = 0
  while (prefix < shorter && original[prefix] === modified[prefix]) {
    prefix++
  }
  let suffix = 0
  while (
    prefix + suffix < shorter &&
    original[original.length - suffix - 1] === modified[modified.length - suffix - 1]
  ) {
    suffix++
  }
  const removed = original.length - prefix - suffix
  const added = modified.length - prefix - suffix
  const changes: LineChange[] = []
  if (prefix) {
    changes.push({ count: prefix, added: false, removed: false })
  }
  if (removed && added && removed * added <= exactMiddleCellLimit) {
    const middle = buildExactLineChanges(
      removed === original.length ? original : original.slice(prefix, prefix + removed),
      added === modified.length ? modified : modified.slice(prefix, prefix + added)
    )
    changes.push(...middle)
  } else {
    if (removed) {
      changes.push({ count: removed, added: false, removed: true })
    }
    if (added) {
      changes.push({ count: added, added: true, removed: false })
    }
  }
  if (suffix) {
    changes.push({ count: suffix, added: false, removed: false })
  }
  return changes
}
