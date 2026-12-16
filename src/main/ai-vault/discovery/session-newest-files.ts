import { siftDownMax } from '../../../shared/collections/max-heap'
import type { FileWithMtime } from '../session-scanner-types'

/** Retain only the requested newest files, preserving traversal order on ties. */
export class SessionNewestFiles<Entry extends Pick<FileWithMtime, 'mtimeMs'> = FileWithMtime> {
  private readonly files: Entry[] = []

  private readonly limit: number

  constructor(limit: number) {
    this.limit = Math.max(0, Math.trunc(limit) || 0)
  }

  /** Return the new or displaced file that was not retained. */
  add(file: Entry): Entry | null {
    if (!Number.isFinite(this.limit)) {
      this.files.push(file)
      return null
    }
    if (!this.wouldRetain(file.mtimeMs)) {
      return file
    }
    let low = 0
    let high = this.files.length
    while (low < high) {
      const middle = (low + high) >>> 1
      if (this.files[middle].mtimeMs >= file.mtimeMs) {
        low = middle + 1
      } else {
        high = middle
      }
    }
    this.files.splice(low, 0, file)
    return this.files.length > this.limit ? (this.files.pop() ?? null) : null
  }

  wouldRetain(mtimeMs: number): boolean {
    if (this.limit <= 0) {
      return false
    }
    const last = this.files.at(-1)
    return !(this.files.length >= this.limit && last && mtimeMs <= last.mtimeMs)
  }

  get size(): number {
    return this.files.length
  }

  /** The unbounded path appends in traversal order, so the sort is not redundant. */
  newest(): Entry[] {
    return [...this.files].sort((a, b) => b.mtimeMs - a.mtimeMs)
  }
}

type BucketEntry = { file: FileWithMtime; order: number }

function oldestFirst(left: BucketEntry, right: BucketEntry): number {
  return right.file.mtimeMs - left.file.mtimeMs || right.order - left.order
}

export class ScopeBucketFiles {
  private readonly files = new Map<string, FileWithMtime>()
  private oldest?: BucketEntry[]
  private order = 0

  constructor(private readonly limit: number) {}

  has(path: string): boolean {
    return this.files.has(path)
  }

  values(): IterableIterator<FileWithMtime> {
    return this.files.values()
  }

  add(file: FileWithMtime): void {
    if (this.files.size < this.limit) {
      this.files.set(file.path, file)
      return
    }
    if (!this.oldest) {
      this.oldest = Array.from(this.files.values(), (entry) => ({
        file: entry,
        order: this.order++
      }))
      for (let index = (this.oldest.length >> 1) - 1; index >= 0; index--) {
        siftDownMax(this.oldest, index, oldestFirst)
      }
    }
    const first = this.oldest[0]
    if (first && file.mtimeMs > first.file.mtimeMs) {
      this.files.delete(first.file.path)
      this.files.set(file.path, file)
      this.oldest[0] = { file, order: this.order++ }
      siftDownMax(this.oldest, 0, oldestFirst)
    }
  }
}
