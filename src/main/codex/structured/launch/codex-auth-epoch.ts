import { normalizeRuntimePathForComparison } from '../../../../shared/file-access/cross-platform-path'

const replacements = new Map<string, number>()
const changing = new Map<string, number>()

export function codexAuthIdentityCurrent(home: string, epoch: number): boolean {
  return (
    !changing.has(normalizeRuntimePathForComparison(home)) &&
    codexReplayAuthEpochForHome(home) === epoch
  )
}

export function codexReplayAuthEpochForHome(home: string): number {
  return replacements.get(normalizeRuntimePathForComparison(home)) ?? 0
}

export async function replaceCodexAuth<T>(home: string, replace: () => Promise<T>): Promise<T> {
  const key = normalizeRuntimePathForComparison(home)
  replacements.set(key, (replacements.get(key) ?? 0) + 1)
  changing.set(key, (changing.get(key) ?? 0) + 1)
  try {
    return await replace()
  } finally {
    replacements.set(key, (replacements.get(key) ?? 0) + 1)
    const remaining = changing.get(key)! - 1
    if (remaining) {
      changing.set(key, remaining)
    } else {
      changing.delete(key)
    }
  }
}
