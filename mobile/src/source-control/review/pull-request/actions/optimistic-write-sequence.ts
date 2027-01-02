// Only the latest user intent may commit or revert optimism; stale responses must leave newer edits visible.

export type OptimisticSeqRef = { current: number }

export function nextSeq(ref: OptimisticSeqRef): number {
  ref.current += 1
  return ref.current
}

export function isLatest(ref: OptimisticSeqRef, seq: number): boolean {
  return ref.current === seq
}

export type OptimisticField<T> = {
  begin: (value: T) => number
  settleSuccess: (seq: number) => boolean
  settleFailure: (seq: number) => boolean
  resolve: (authoritative: T) => T
  peek: () => T | undefined
  reset: () => boolean
}

export function createOptimisticField<T>(onChange?: () => void): OptimisticField<T> {
  const seqRef: OptimisticSeqRef = { current: 0 }
  let optimistic: { seq: number; value: T } | null = null

  const clear = (): void => {
    optimistic = null
    onChange?.()
  }

  return {
    begin(value: T): number {
      const seq = nextSeq(seqRef)
      optimistic = { seq, value }
      onChange?.()
      return seq
    },
    settleSuccess(seq: number): boolean {
      if (!isLatest(seqRef, seq) || optimistic?.seq !== seq) {
        return false
      }
      clear()
      return true
    },
    settleFailure(seq: number): boolean {
      if (!isLatest(seqRef, seq) || optimistic?.seq !== seq) {
        return false
      }
      clear()
      return true
    },
    resolve(authoritative: T): T {
      return optimistic !== null ? optimistic.value : authoritative
    },
    peek(): T | undefined {
      return optimistic !== null ? optimistic.value : undefined
    },
    reset(): boolean {
      if (optimistic === null) {
        return false
      }
      clear()
      return true
    }
  }
}
