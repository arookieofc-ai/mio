import {
  isAiVaultSessionRecoverableEmpty,
  isAiVaultSessionResumableContent,
  type AiVaultSession
} from '../../../shared/ai-vault/contracts/ai-vault-types'
import { dedupeScannedSessions, sessionAliasKey } from '../parsing/session-root-dedup'
import { codexSessionRootRank } from '../scanners/codex/codex-session-root-dedup'

/** The fields the scan changed after the cache row (host, enrichment), including removed ones. */
export function shallowPatch(
  cached: AiVaultSession,
  session: AiVaultSession
): Record<string, unknown> | undefined {
  const before: Record<string, unknown> = cached
  const after: Record<string, unknown> = session
  const enumerable = Object.prototype.propertyIsEnumerable
  const changed: [string, unknown][] = []
  const oldKeys = Object.keys(before)
  const newKeys = Object.keys(after)
  for (let index = 0; index < newKeys.length; index++) {
    const key = newKeys[index]
    const value = after[key]
    const known = oldKeys[index] === key || enumerable.call(before, key)
    if ((known ? before[key] : undefined) !== value) {
      changed.push([key, value])
    }
  }
  for (let index = 0; index < oldKeys.length; index++) {
    const key = oldKeys[index]
    if (newKeys[index] !== key && !enumerable.call(after, key)) {
      changed.push([key, undefined])
    }
  }
  return changed.length > 0 ? Object.fromEntries(changed) : undefined
}

const GROUP_BITS = 30
const DIGIT_BITS = 10
const DIGIT_MASK = (1 << DIGIT_BITS) - 1

// Groups only need to bring alias rows together; a rare collision just dedupes a few unrelated rows by their real keys.
export function hashGroup(value: string): number {
  let low = 0x811c9dc5
  let high = 0x01000193
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index)
    low = Math.imul(low ^ code, 0x01000193)
    high = Math.imul(high ^ code, 0x5bd1e995)
  }
  // Small-integer range keeps the record free of a boxed number.
  return (high ^ (low >>> 7)) & ((1 << GROUP_BITS) - 1)
}

export function stableSessionGroupOrder(records: readonly { group: number }[]): Uint32Array {
  let order = new Uint32Array(records.length)
  for (let index = 0; index < order.length; index++) {
    order[index] = index
  }
  if (order.length < 128) {
    return order.sort((left, right) => records[left].group - records[right].group)
  }
  let next = new Uint32Array(order.length)
  const ends = new Uint32Array(DIGIT_MASK + 1)
  for (let shift = 0; shift < GROUP_BITS; shift += DIGIT_BITS) {
    ends.fill(0)
    for (const record of records) {
      ends[(record.group >>> shift) & DIGIT_MASK]++
    }
    for (let digit = 1; digit < ends.length; digit++) {
      ends[digit] += ends[digit - 1]
    }
    for (let position = order.length - 1; position >= 0; position--) {
      const index = order[position]
      const digit = (records[index].group >>> shift) & DIGIT_MASK
      next[--ends[digit]] = index
    }
    ;[order, next] = [next, order]
  }
  return order
}

/** Records an alias group loses: duplicate ids, then the existing alias choice. */
export function losingMembers(members: readonly [number, AiVaultSession | null][]): number[] {
  const byId = new Map<string, number>()
  const losers: number[] = []
  for (const [index, session] of members) {
    if (!session) {
      continue
    }
    const previous = byId.get(session.id)
    if (previous !== undefined) {
      losers.push(previous)
    }
    byId.set(session.id, index)
  }
  const sessions = new Map<AiVaultSession, number>()
  for (const [index, session] of members) {
    if (session && byId.get(session.id) === index) {
      sessions.set(session, index)
    }
  }
  // A batch parsed each Codex copy alone; pick among copies of one rollout as its single candidate would.
  const codexCopies = new Map<string, AiVaultSession[]>()
  const contenders: AiVaultSession[] = []
  for (const session of sessions.keys()) {
    const alias = session.agent === 'codex' ? sessionAliasKey(session) : null
    const copies = alias ? codexCopies.get(alias) : undefined
    if (copies) {
      copies.push(session)
    } else if (alias) {
      codexCopies.set(alias, [session])
    } else {
      contenders.push(session)
    }
  }
  for (const copies of codexCopies.values()) {
    copies.sort(
      (a, b) =>
        codexSessionRootRank(a.codexHome) - codexSessionRootRank(b.codexHome) ||
        Number(a.filePath.endsWith('.zst')) - Number(b.filePath.endsWith('.zst')) ||
        (a.filePath < b.filePath ? -1 : a.filePath > b.filePath ? 1 : 0)
    )
    contenders.push(copies.find(isReadable) ?? copies[0])
  }
  const kept = new Set(dedupeScannedSessions(contenders))
  for (const [session, index] of sessions) {
    if (!kept.has(session)) {
      losers.push(index)
    }
  }
  return losers
}

function isReadable(session: AiVaultSession): boolean {
  return isAiVaultSessionResumableContent(session) || isAiVaultSessionRecoverableEmpty(session)
}
