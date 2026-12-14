import { defineMethod } from '../../core'
import { WorktreeShow } from '../../../../../shared/rpc-contract/workspaces/worktree-params'

export const WORKTREE_SHOW_METHOD = defineMethod({
  name: 'worktree.show',
  permission: 'workspace',
  params: WorktreeShow,
  handler: async (params, { runtime }) => ({
    worktree: await runtime.showManagedWorktree(params.worktree, undefined, {
      matchFolders: params.matchFolderWorkspaces === true
    })
  })
})
