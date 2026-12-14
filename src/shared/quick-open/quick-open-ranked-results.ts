import { compareFileNames } from '../file-listing/file-name-sort'

type RankedResult = { path: string; score: number; inputIndex: number }

function compareRankedResult(left: RankedResult, right: RankedResult): number {
  return (
    left.score - right.score ||
    compareFileNames(left.path, right.path) ||
    left.inputIndex - right.inputIndex
  )
}

export class QuickOpenRankedResults {
  private readonly heap: RankedResult[] = []
  private distinctPaths?: Set<string>

  constructor(private readonly limit: number) {}

  filledBelow(score: number): boolean {
    return this.heap.length === this.limit && this.heap[0].score < score
  }

  add(path: string, score: number, inputIndex: number): void {
    const { heap, limit } = this
    if (heap.length === limit && score > heap[0].score) {
      return
    }
    const candidate = { path, score, inputIndex }
    if (heap.length === limit && compareRankedResult(candidate, heap[0]) >= 0) {
      return
    }
    this.insert(candidate)
  }

  addDistinctPath(path: string): void {
    const { heap, limit } = this
    if (heap.length === limit && compareFileNames(path, heap[0].path) >= 0) {
      return
    }
    const paths = (this.distinctPaths ??= new Set())
    if (paths.has(path)) {
      return
    }
    if (heap.length === limit) {
      paths.delete(heap[0].path)
    }
    paths.add(path)
    this.insert({ path, score: 0, inputIndex: 0 })
  }

  private insert(candidate: RankedResult): void {
    const { heap, limit } = this
    if (heap.length < limit) {
      heap.push(candidate)
      siftResultUp(heap, heap.length - 1)
      return
    }
    heap[0] = candidate
    siftResultDown(heap)
  }

  sorted(): readonly RankedResult[] {
    return this.heap.sort(compareRankedResult)
  }
}

function siftResultUp(heap: RankedResult[], startIndex: number): void {
  let index = startIndex
  while (index > 0) {
    const parentIndex = Math.floor((index - 1) / 2)
    if (compareRankedResult(heap[index], heap[parentIndex]) <= 0) {
      return
    }
    ;[heap[index], heap[parentIndex]] = [heap[parentIndex], heap[index]]
    index = parentIndex
  }
}

function siftResultDown(heap: RankedResult[]): void {
  let index = 0
  while (true) {
    const leftIndex = index * 2 + 1
    if (leftIndex >= heap.length) {
      return
    }
    const rightIndex = leftIndex + 1
    const worseChildIndex =
      rightIndex < heap.length && compareRankedResult(heap[rightIndex], heap[leftIndex]) > 0
        ? rightIndex
        : leftIndex
    if (compareRankedResult(heap[worseChildIndex], heap[index]) <= 0) {
      return
    }
    ;[heap[index], heap[worseChildIndex]] = [heap[worseChildIndex], heap[index]]
    index = worseChildIndex
  }
}
