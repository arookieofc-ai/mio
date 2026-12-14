export function keepLongestIncreasing(
  values: readonly (number | undefined)[]
): (number | undefined)[] {
  const tails: number[] = []
  const tailIndex: number[] = []
  const parent: number[] = Array.from({ length: values.length }, () => -1)
  values.forEach((value, index) => {
    if (value === undefined) {
      return
    }
    let low = 0
    let high = tails.length
    while (low < high) {
      const middle = (low + high) >> 1
      if (tails[middle]! < value) {
        low = middle + 1
      } else {
        high = middle
      }
    }
    tails[low] = value
    tailIndex[low] = index
    parent[index] = low > 0 ? tailIndex[low - 1]! : -1
  })
  const kept: (number | undefined)[] = Array.from({ length: values.length }, () => undefined)
  let cursor = tailIndex.at(-1) ?? -1
  while (cursor !== -1) {
    kept[cursor] = values[cursor]
    cursor = parent[cursor]!
  }
  return kept
}
