import { useCallback, useSyncExternalStore } from 'react'

const EMPTY_STAGED_PATHS: ReadonlySet<string> = new Set()
const stagedScopePaths = new Map<string, ReadonlySet<string>>()
const scopeListeners = new Map<string, Set<() => void>>()

export function syncStagedScopePaths(scope: string, paths?: ReadonlySet<string>): void {
  void (paths?.size ? stagedScopePaths.set(scope, new Set(paths)) : stagedScopePaths.delete(scope))
  scopeListeners.get(scope)?.forEach((listener) => listener())
}

export const isNativeChatStagedFileInScope = (
  scope: string | null | undefined,
  path: string
): boolean => Boolean(scope && stagedScopePaths.get(scope)?.has(path))

function subscribeStagedScope(scope: string | null | undefined, listener: () => void): () => void {
  if (!scope) {
    return () => {}
  }
  const set = scopeListeners.get(scope) ?? new Set<() => void>()
  scopeListeners.set(scope, set)
  set.add(listener)
  return () => {
    set.delete(listener)
    void (!set.size && scopeListeners.delete(scope))
  }
}

export function useNativeChatStagedScopePaths(
  scope: string | null | undefined
): ReadonlySet<string> {
  const subscribe = useCallback(
    (listener: () => void) => subscribeStagedScope(scope, listener),
    [scope]
  )
  const snap = useCallback(
    () => (scope ? (stagedScopePaths.get(scope) ?? EMPTY_STAGED_PATHS) : EMPTY_STAGED_PATHS),
    [scope]
  )
  return useSyncExternalStore(subscribe, snap, () => EMPTY_STAGED_PATHS)
}

export function useIsNativeChatStagedFileInScope(
  scope: string | null | undefined,
  path: string
): boolean {
  const subscribe = useCallback(
    (listener: () => void) => subscribeStagedScope(scope, listener),
    [scope]
  )
  const snap = useCallback(() => isNativeChatStagedFileInScope(scope, path), [path, scope])
  return useSyncExternalStore(subscribe, snap, () => false)
}
