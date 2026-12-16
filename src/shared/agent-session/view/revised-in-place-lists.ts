// A list maps to the list it was copied from with entries replaced at these positions, nothing moved.
// Held weakly, so a stream's revisions don't keep each earlier list alive through the next.
const revisions = new WeakMap<
  readonly object[],
  { from: WeakRef<readonly object[]>; at: readonly number[] }
>()

/** Records that `next` is `from` with only the entries at `at` replaced, so each later stage can
 *  revise its own last output at those rows instead of walking the whole list again. */
export function noteRevisedInPlace<T extends object>(
  next: readonly T[],
  from: readonly T[],
  at: readonly number[]
): void {
  if (next !== from && next.length === from.length) {
    revisions.set(next, { from: new WeakRef(from), at })
  }
}

/** The list `next` was revised from, with the positions it replaced, while that list is alive. */
export function revisedInPlace<T extends object>(
  next: readonly T[]
): { from: readonly T[]; at: readonly number[] } | undefined {
  const revision = revisions.get(next)
  const from = revision?.from.deref()
  if (!revision || !from) {
    return undefined
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only lists of one row type are linked.
  return { from: from as readonly T[], at: revision.at }
}

/** Positions `next` replaced in `from`, when it is a revision of exactly that list. */
export function positionsRevisedFrom<T extends object>(
  next: readonly T[],
  from: readonly T[]
): readonly number[] | undefined {
  const revision = revisions.get(next)
  return revision && revision.from.deref() === from ? revision.at : undefined
}

const appendedFrom = new WeakMap<readonly object[], WeakRef<readonly object[]>>()
const noChanges: readonly number[] = []

export function appendRows<T extends object>(from: readonly T[], rows: readonly T[]): T[] {
  const next = from.concat(rows)
  appendedFrom.set(next, new WeakRef(from))
  return next
}

export function hasUnchangedPrefix<T extends object>(
  next: readonly T[],
  from: readonly T[]
): boolean {
  if (next.length < from.length) {
    return false
  }
  if (next === from || appendedFrom.get(next)?.deref() === from) {
    return true
  }
  for (let index = 0; index < from.length; index++) {
    if (next[index] !== from[index]) {
      return false
    }
  }
  return true
}

export function positionsToCheckBeforeAppend<T extends object>(
  next: readonly T[],
  from: readonly T[]
): Iterable<number> {
  if (next.length === from.length) {
    return positionsRevisedFrom(next, from) ?? from.keys()
  }
  return hasUnchangedPrefix(next, from) ? noChanges : from.keys()
}

export function createRevisionBase<T extends object>(
  accepts: (previous: T, next: T) => boolean
): (rows: readonly T[]) => readonly T[] {
  const bases = new WeakMap<readonly T[], readonly T[]>()
  return (rows) => {
    const cached = bases.get(rows)
    if (cached) {
      return cached
    }
    const revision = revisedInPlace(rows)
    if (!revision || !revision.at.every((index) => accepts(revision.from[index]!, rows[index]!))) {
      return rows
    }
    const base = bases.get(revision.from) ?? revision.from
    bases.set(rows, base)
    return base
  }
}
