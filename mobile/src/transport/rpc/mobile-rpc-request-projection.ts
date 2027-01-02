const WORKTREE_VISIBILITY_SOURCE_DEFAULTS_PARAM = 'supportsWorktreeVisibilitySourceDefaults'

export function projectMobileRpcRequestParams(method: string, params: unknown): unknown {
  if (method !== 'worktree.ps') {
    return params
  }
  if (params && typeof params === 'object' && !Array.isArray(params)) {
    return { ...params, [WORKTREE_VISIBILITY_SOURCE_DEFAULTS_PARAM]: true }
  }
  return { [WORKTREE_VISIBILITY_SOURCE_DEFAULTS_PARAM]: true }
}
