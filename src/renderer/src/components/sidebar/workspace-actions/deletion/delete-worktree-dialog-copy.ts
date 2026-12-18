import { isFolderRepo } from '../../../../../../shared/repository/repo-kind'
import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import type { Repo } from '../../../../../../shared/repository/repo-types'
import type { Worktree } from '../../../../../../shared/worktree/types'

type WorktreeRepoRef = Pick<Worktree, 'repoId'>

export function isFolderWorkspaceDelete(
  repoMap: ReadonlyMap<string, Repo>,
  worktree: WorktreeRepoRef | null | undefined
): boolean {
  if (!worktree) {
    return false
  }
  const repo = repoMap.get(worktree.repoId)
  return repo ? isFolderRepo(repo) : false
}

export function countFolderWorkspaceDeletes(
  repoMap: ReadonlyMap<string, Repo>,
  worktrees: readonly WorktreeRepoRef[]
): number {
  return worktrees.filter((item) => isFolderWorkspaceDelete(repoMap, item)).length
}

type DeleteRemovalScope = 'folder' | 'mixed' | 'git'

function getDeleteRemovalScope(deleteCount: number, folderDeleteCount: number): DeleteRemovalScope {
  if (deleteCount > 0 && folderDeleteCount === deleteCount) {
    return 'folder'
  }
  return folderDeleteCount > 0 && folderDeleteCount < deleteCount ? 'mixed' : 'git'
}

// Templates use <target/> (filled with the workspace name) or <target>…</target> and <descendants>…</descendants>.
function getBatchDeleteDescription(
  count: number,
  scope: DeleteRemovalScope,
  t: Translate = translate
): string {
  if (scope === 'folder') {
    return t(
      'auto.components.sidebar.DeleteWorktreeDialog.removeBatchFolder',
      'Remove <target>{{count}} workspaces</target> from Mio. Project folders on disk will not be deleted.',
      {
        count,
        defaultValue_one:
          'Remove <target>{{count}} workspace</target> from Mio. Project folders on disk will not be deleted.'
      }
    )
  }
  if (scope === 'mixed') {
    return t(
      'auto.components.sidebar.DeleteWorktreeDialog.removeBatchMixed',
      'Remove <target>{{count}} workspaces</target> from Mio. Git worktrees will also be removed from git and disk; folder workspaces will only remove the Mio workspace entry.',
      {
        count,
        defaultValue_one:
          'Remove <target>{{count}} workspace</target> from Mio. Git worktrees will also be removed from git and disk; folder workspaces will only remove the Mio workspace entry.'
      }
    )
  }
  return t(
    'auto.components.sidebar.DeleteWorktreeDialog.removeBatchGit',
    'Deletes {{count}} worktrees and their branches (kept if unmerged).',
    {
      count,
      defaultValue_one: 'Deletes {{count}} worktree and its branch (kept if unmerged).'
    }
  )
}

export function getDeleteWorktreeDialogCopy(
  args: {
    isBatchDelete: boolean
    worktreeCount: number
    folderWorkspaceDeleteCount: number
    isFolderWorkspaceDelete: boolean
  },
  t: Translate = translate
): {
  targetClassName: string
  description: string
  mainWorktreeBlocker: string
} {
  return {
    targetClassName: args.isBatchDelete
      ? 'font-medium text-foreground'
      : 'break-all font-medium text-foreground',
    description: args.isBatchDelete
      ? getBatchDeleteDescription(
          args.worktreeCount,
          getDeleteRemovalScope(args.worktreeCount, args.folderWorkspaceDeleteCount),
          t
        )
      : args.isFolderWorkspaceDelete
        ? t(
            'auto.components.sidebar.DeleteWorktreeDialog.removeSingleFolderFromMio',
            'Removes it from Mio. The folder on disk is kept.'
          )
        : t(
            'auto.components.sidebar.DeleteWorktreeDialog.deleteSingleWorktreeAndBranch',
            'Deletes the worktree, local changes, and its branch if merged.'
          ),
    mainWorktreeBlocker: args.isFolderWorkspaceDelete
      ? t(
          'auto.components.sidebar.DeleteWorktreeDialog.removeFolderProjectInstead',
          'Remove the folder project instead of deleting this workspace.'
        )
      : t(
          'auto.components.sidebar.DeleteWorktreeDialog.gitBlocksMainWorktree',
          'Git does not allow removing the main worktree.'
        )
  }
}

export function getDeleteWorktreeLineageDialogDescription(
  args: {
    childWorkspaceCount: number
    keepChildren: boolean
    isFolderWorkspaceDelete: boolean
    deleteTargetCount: number
    folderWorkspaceDeleteCount: number
  },
  t: Translate = translate
): string | null {
  const count = args.childWorkspaceCount
  if (args.keepChildren) {
    return args.isFolderWorkspaceDelete
      ? null
      : t(
          'auto.components.sidebar.DeleteWorktreeDialog.keepsChildren',
          'Keeps {{count}} child workspaces.',
          {
            count,
            defaultValue_one: 'Keeps {{count}} child workspace.'
          }
        )
  }
  const scope = getDeleteRemovalScope(args.deleteTargetCount, args.folderWorkspaceDeleteCount)
  if (scope === 'folder') {
    return t(
      'auto.components.sidebar.DeleteWorktreeDialog.removeWithChildrenFolder',
      'Remove <target/> and <descendants>{{count}} child workspaces</descendants> from Mio. Project folders on disk will not be deleted.',
      {
        count,
        defaultValue_one:
          'Remove <target/> and <descendants>{{count}} child workspace</descendants> from Mio. Project folders on disk will not be deleted.'
      }
    )
  }
  if (scope === 'mixed') {
    return t(
      'auto.components.sidebar.DeleteWorktreeDialog.removeWithChildrenMixed',
      'Remove <target/> and <descendants>{{count}} child workspaces</descendants> from Mio. Git worktrees will also be removed from git and disk; folder workspaces will only remove the Mio workspace entry.',
      {
        count,
        defaultValue_one:
          'Remove <target/> and <descendants>{{count}} child workspace</descendants> from Mio. Git worktrees will also be removed from git and disk; folder workspaces will only remove the Mio workspace entry.'
      }
    )
  }
  return t(
    'auto.components.sidebar.DeleteWorktreeDialog.alsoDeletesChildren',
    'Also deletes {{count}} child workspaces.',
    { count, defaultValue_one: 'Also deletes {{count}} child workspace.' }
  )
}

export function getDeleteWorktreeDialogTitle(
  args: {
    isBatchDelete: boolean
    name: string
    worktreeCount: number
  },
  t: Translate = translate
): string {
  const { name } = args
  if (args.isBatchDelete) {
    return t('worktree.delete.batchTitle', 'Delete {{count}} workspaces?', {
      count: args.worktreeCount
    })
  }
  return t('worktree.delete.singleTitle', 'Delete {{name}}?', { name })
}
