import { diffArrays, type ArrayChange } from 'diff'
import {
  buildPrefixSuffixChanges,
  exceedsLineEditBudget
} from '../../../../../src/shared/source-control/diff/line-diff'
import { findMobileDiffLineAnchors } from './mobile-diff-line-anchors'

export type MobileDiffChange = Pick<ArrayChange<string>, 'count' | 'added' | 'removed'>

// Limit edit-search cost for large rewrites.
const MAX_EDIT_LENGTH = 250
// Why: a failed section search costs about as much as a failed whole-file one, so sections share a budget.
const MAX_ANCHORED_EDIT_LENGTH = 10 * MAX_EDIT_LENGTH

function alignedReplacements(
  original: string[],
  modified: string[],
  start: number,
  budget: number
): MobileDiffChange[] | undefined {
  const changes: MobileDiffChange[] = []
  const additions = new Set<string>()
  let addedLengths = 0
  if (start) {
    changes.push({ count: start, added: false, removed: false })
  }
  let index = start
  while (index < original.length) {
    const first = index
    while (index < original.length && original[index] !== modified[index]) {
      if (budget < 2) {
        return undefined
      }
      budget -= 2
      index++
    }
    for (let cursor = first; cursor < index; cursor++) {
      if (original[cursor] === original[first - 1] || original[cursor] === original[index]) {
        return undefined
      }
      const line = modified[cursor]
      additions.add(line)
      addedLengths |= 1 << line.length
    }
    const count = index - first
    changes.push({ count, added: false, removed: true }, { count, added: true, removed: false })
    const common = index
    while (index < original.length && original[index] === modified[index]) {
      index++
    }
    if (index > common) {
      changes.push({ count: index - common, added: false, removed: false })
    }
  }
  for (let cursor = start; cursor < original.length; cursor++) {
    const line = original[cursor]
    if ((addedLengths & (1 << line.length)) !== 0 && additions.has(line)) {
      return undefined
    }
  }
  return changes
}

function exceedsMobileEditBudget(
  original: string[],
  modified: string[],
  budget: number,
  start: number
): boolean {
  if (original.length + modified.length - 2 * start <= budget) {
    return false
  }
  if (original[start + 1] !== modified[start + 1]) {
    const difference = original.length - modified.length
    const maxRemovals = Math.floor((budget + difference) / 2)
    const maxAdditions = Math.floor((budget - difference) / 2)
    const end = Math.min(start + budget, original.length)
    const reachable = new Set(modified.slice(start, end + maxAdditions))
    let requiredRemovals = 0
    for (let index = start; index < end; index++) {
      if (!reachable.has(original[index]) && ++requiredRemovals > maxRemovals) {
        return true
      }
    }
  }
  return exceedsLineEditBudget(original, modified, budget, start)
}

function diffWithinBudget(original: string[], modified: string[], maxEditLength: number) {
  if (maxEditLength === 0 || Math.abs(original.length - modified.length) > maxEditLength) {
    return undefined
  }
  let start = 0
  const shorter = Math.min(original.length, modified.length)
  while (start < shorter && original[start] === modified[start]) {
    start++
  }
  if (original.length === modified.length) {
    const changes = alignedReplacements(original, modified, start, maxEditLength)
    if (changes) {
      return changes
    }
  }
  if (exceedsMobileEditBudget(original, modified, maxEditLength, start)) {
    return undefined
  }
  return diffArrays(original, modified, { maxEditLength })
}

export function* buildMobileDiffChanges(
  originalKeys: string[],
  modifiedKeys: string[]
): Generator<MobileDiffChange> {
  const changes = diffWithinBudget(originalKeys, modifiedKeys, MAX_EDIT_LENGTH)
  if (changes) {
    yield* changes
    return
  }
  const anchors = findMobileDiffLineAnchors(originalKeys, modifiedKeys)
  if (anchors.length === 0) {
    yield* buildPrefixSuffixChanges(originalKeys, modifiedKeys)
    return
  }
  anchors.push({ originalIndex: originalKeys.length, modifiedIndex: modifiedKeys.length })
  let originalStart = 0
  let modifiedStart = 0
  let editBudget = MAX_ANCHORED_EDIT_LENGTH
  for (const { originalIndex, modifiedIndex } of anchors) {
    if (originalStart < originalIndex || modifiedStart < modifiedIndex) {
      const originalSection = originalKeys.slice(originalStart, originalIndex)
      const modifiedSection = modifiedKeys.slice(modifiedStart, modifiedIndex)
      // One-sided sections are already exact as prefix/suffix, so they spend no budget.
      const maxEditLength =
        originalSection.length > 0 && modifiedSection.length > 0
          ? Math.min(MAX_EDIT_LENGTH, editBudget)
          : 0
      const sectionChanges = diffWithinBudget(originalSection, modifiedSection, maxEditLength)
      editBudget -= sectionChanges ? countEdits(sectionChanges) : maxEditLength
      yield* sectionChanges ?? buildPrefixSuffixChanges(originalSection, modifiedSection)
    }
    if (originalIndex < originalKeys.length) {
      yield { count: 1, added: false, removed: false }
    }
    originalStart = originalIndex + 1
    modifiedStart = modifiedIndex + 1
  }
}

function countEdits(changes: readonly MobileDiffChange[]): number {
  let edits = 0
  for (const change of changes) {
    if (change.added || change.removed) {
      edits += change.count
    }
  }
  return edits
}
