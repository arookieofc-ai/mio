import type { JiraIssue } from '../../../../src/shared/jira/jira-types'
import {
  buildJiraWorkspaceSource,
  getWorkspaceSourceName,
  type WorkspaceSourceLinkedItem as MobileLinkedWorkItem
} from '../../../../src/shared/new-workspace/workspace-source'
import { resolveComposerBranchPick as resolveSharedComposerBranchPick } from '../../../../src/shared/new-workspace/composer-branch-selection'
import type { MobileComposerCreateSelection } from './mobile-composer-source-types'
import type { GitPushTarget as WorkspaceCreateGitPushTarget } from '../../../../src/shared/worktree/types'

export function resolveWorkItemAutoName(item: {
  type: 'issue' | 'pr' | 'mr'
  number: number
  title: string
  provider: 'github' | 'gitlab' | 'linear'
  linearIdentifier?: string
}): string {
  return getWorkspaceSourceName({ ...item, url: '' }).seedName
}

export function resolveJiraAutoName(issue: Pick<JiraIssue, 'key' | 'title' | 'url'>): string {
  return getWorkspaceSourceName(buildJiraWorkspaceSource(issue)).seedName
}

export function resolveComposerCreateSelection(args: {
  linkedWorkItem: MobileLinkedWorkItem | null
  base: {
    baseBranch?: string
    compareBaseRef?: string
    pushTarget?: WorkspaceCreateGitPushTarget
    branchNameOverride?: string
  }
  branch: { refName: string; localBranchName: string } | null
  reuseEligibleBranch: string | null
  reuseSelectedBranch: boolean
  branchCreateIntent: boolean
  name: string
}): MobileComposerCreateSelection | null {
  const { linkedWorkItem, base, branch, reuseEligibleBranch, reuseSelectedBranch } = args
  if (linkedWorkItem) {
    return {
      kind: 'work-item',
      item: linkedWorkItem,
      baseBranch: base.baseBranch,
      compareBaseRef: base.compareBaseRef,
      pushTarget: base.pushTarget,
      branchNameOverride: base.branchNameOverride
    }
  }
  if (branch && base.baseBranch) {
    return {
      kind: 'branch',
      baseBranch: base.baseBranch,
      refName: branch.refName,
      localBranchName: branch.localBranchName,
      reuse: reuseSelectedBranch && reuseEligibleBranch === branch.localBranchName,
      branchNameOverride: base.branchNameOverride
    }
  }
  if (args.branchCreateIntent && args.name.trim()) {
    return { kind: 'new-branch', branchName: args.name.trim() }
  }
  return null
}

export type ComposerBranchPick = {
  base: { baseBranch: string; branchNameOverride?: string }
  reuseEligibleBranch: string | null
  reuseSelectedBranch: boolean
  name?: string
  lastAutoName?: string
}

export function resolveComposerBranchPick(args: {
  refName: string
  localBranchName: string
  currentName: string
  lastAutoName: string
  worktreeBranches: readonly string[]
}): ComposerBranchPick {
  const selection = resolveSharedComposerBranchPick(args)
  return {
    base: {
      baseBranch: selection.baseBranch,
      branchNameOverride: selection.branchNameOverride
    },
    reuseEligibleBranch: selection.reuseEligibleBranch,
    reuseSelectedBranch: selection.defaultReuse,
    ...(selection.name !== undefined && selection.lastAutoName !== undefined
      ? { name: selection.name, lastAutoName: selection.lastAutoName }
      : {})
  }
}
