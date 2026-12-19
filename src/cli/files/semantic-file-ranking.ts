import { createQuickOpenInventoryRanker } from '../../shared/quick-open/quick-open-path-search'
import {
  sliceAtCodeUnitLimit,
  sliceTailAtCodeUnitLimit
} from '../../shared/text/surrogate-safe-text-slice'

type Score = (texts: string[]) => Promise<number[]>
export type Candidate = { path: string; score?: number; context?: string; line?: number }

const MAX_FILES = 192
const MAX_GROUPS = 96
const KEEP_GROUPS = 8
const EXCERPT_CHARS = 512

export function sourceCandidateLimit(limit: number, budget: number): number {
  const excerptsNeeded = Math.min(limit, Math.ceil(budget / EXCERPT_CHARS))
  return Math.min(20, Math.max(4, excerptsNeeded * 2))
}

function describePath(path: string): string {
  return sliceTailAtCodeUnitLimit(path, 240)
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[/_.-]+/g, ' ')
}

function descending(left: { score: number }, right: { score: number }): number {
  return right.score - left.score
}

export function lexicalPaths(query: string, paths: string[], limit: number): string[] {
  return createQuickOpenInventoryRanker()(query, paths, limit).paths
}

export async function rankSemanticPaths(query: string, paths: string[], score: Score) {
  const lexical = paths.length > MAX_FILES ? lexicalPaths(query, paths, 32) : []
  let pool = paths.slice().sort()
  while (pool.length > MAX_FILES) {
    const width = Math.ceil(pool.length / MAX_GROUPS)
    const groups: string[][] = []
    for (let start = 0; start < pool.length; start += width) {
      groups.push(pool.slice(start, start + width))
    }
    const scores = await score(
      groups.map((group) => {
        const middle = Math.floor(group.length / 2)
        return [group[0], group[middle], group.at(-1)!].map(describePath).join('\n')
      })
    )
    pool = groups
      .map((group, index) => ({ group, score: scores[index] }))
      .sort(descending)
      .slice(0, KEEP_GROUPS)
      .flatMap(({ group }) => group)
  }
  const candidates = [...new Set([...lexical, ...pool])]
  const scores = await score(candidates.map(describePath))
  return candidates
    .map((path, index) => ({ path, score: scores[index] }))
    .sort(
      (left, right) =>
        Number(right.path === query) - Number(left.path === query) || descending(left, right)
    )
}

function excerpts(path: string, source: string) {
  const pieces: { path: string; line: number; context: string }[] = []
  let line = 1
  let start = 0
  while (start < source.length) {
    const end = start + EXCERPT_CHARS
    const newline = source.lastIndexOf('\n', end - 1)
    const context =
      end < source.length && newline > start
        ? source.slice(start, newline + 1)
        : sliceAtCodeUnitLimit(source.slice(start), EXCERPT_CHARS)
    if (context.trim()) {
      pieces.push({ path, line, context })
    }
    start += context.length
    line += context.split('\n').length - 1
  }
  return pieces
}

export async function selectFileContext(
  sources: { path: string; source: string }[],
  score: Score,
  limit: number,
  budget: number
): Promise<Candidate[]> {
  const pieces = sources.flatMap(({ path, source }) => excerpts(path, source))
  const scores = await score(pieces.map((piece) => `${describePath(piece.path)}\n${piece.context}`))
  const ordered = pieces
    .map((piece, index) => ({ ...piece, score: scores[index] }))
    .sort(descending)
  const matches = new Map<string, Candidate>()
  for (const piece of ordered) {
    if (matches.has(piece.path)) {
      continue
    }
    const context = sliceAtCodeUnitLimit(piece.context, budget)
    if (!context) {
      continue
    }
    matches.set(piece.path, { ...piece, context })
    budget -= context.length
    if (matches.size >= limit || budget <= 0) {
      break
    }
  }
  return [...matches.values()]
}
