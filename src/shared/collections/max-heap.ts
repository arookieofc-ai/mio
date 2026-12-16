export function siftUpMax<T>(
  heap: T[],
  startIndex: number,
  compare: (left: T, right: T) => number
): void {
  let index = startIndex
  while (index > 0) {
    const parent = (index - 1) >> 1
    if (compare(heap[parent]!, heap[index]!) >= 0) {
      break
    }
    ;[heap[parent], heap[index]] = [heap[index]!, heap[parent]!]
    index = parent
  }
}

export function siftDownMax<T>(
  heap: T[],
  startIndex: number,
  compare: (left: T, right: T) => number
): void {
  let index = startIndex
  const length = heap.length
  while (true) {
    const left = index * 2 + 1
    if (left >= length) {
      break
    }
    const right = left + 1
    const larger = right < length && compare(heap[right]!, heap[left]!) > 0 ? right : left
    if (compare(heap[index]!, heap[larger]!) >= 0) {
      break
    }
    ;[heap[index], heap[larger]] = [heap[larger]!, heap[index]!]
    index = larger
  }
}
