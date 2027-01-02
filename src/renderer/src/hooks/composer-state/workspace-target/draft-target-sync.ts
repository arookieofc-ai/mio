import type { ComposerWorkspaceState } from '../composer-target-state-contract'
import { useEffect } from 'react'
import { pickerRepos } from '../../../../../shared/project/catalog/hidden-projects'

export function useDraftTargetSync(targetState: ComposerWorkspaceState): void {
  const { agentPrompt, attachmentPaths, linkedWorkItem, name, note, setRepoId, taskSourceContext } =
    targetState.sourceContextState
  const {
    baseBranch,
    baseBranchNamesWorkspace,
    compareBaseRef,
    linkedGitLabIssue,
    linkedGitLabMR,
    linkedIssue,
    linkedPR,
    tuiAgent
  } = targetState.workspaceIdentityState
  const {
    eligibleRepos,
    fetchSparsePresets,
    persistDraft,
    setNewWorkspaceDraft,
    sparsePresetsByRepo
  } = targetState.composerTargetStore
  const {
    folderSourceRepos,
    isProjectGroupTarget,
    selectedRepo,
    selectedRepoIsGit,
    selectedWorkspaceTarget
  } = targetState.runtimeTargetSelection
  const { pendingInitialWorkspaceTarget, repoId, selectedProjectGroup } =
    targetState.initialTargetState

  useEffect(() => {
    if (!persistDraft) {
      return
    }
    setNewWorkspaceDraft({
      repoId: repoId || null,
      projectId:
        selectedProjectGroup !== null
          ? null
          : selectedWorkspaceTarget.status === 'ready'
            ? selectedWorkspaceTarget.target.projectId
            : null,
      projectGroupId: selectedProjectGroup?.id ?? null,
      hostId:
        selectedProjectGroup !== null
          ? null
          : selectedWorkspaceTarget.status === 'ready'
            ? selectedWorkspaceTarget.target.hostId
            : null,
      projectHostSetupId:
        selectedProjectGroup !== null
          ? null
          : selectedWorkspaceTarget.status === 'ready'
            ? selectedWorkspaceTarget.target.projectHostSetupId
            : null,
      name,
      prompt: agentPrompt,
      note,
      attachments: attachmentPaths,
      linkedWorkItem,
      linkedTaskSourceContext: taskSourceContext,
      agent: tuiAgent,
      linkedIssue,
      linkedPR,
      linkedGitLabIssue,
      linkedGitLabMR,
      ...(baseBranch !== undefined ? { baseBranch, baseBranchNamesWorkspace } : {}),
      ...(compareBaseRef !== undefined ? { compareBaseRef } : {})
    })
  }, [
    persistDraft,
    agentPrompt,
    attachmentPaths,
    baseBranch,
    baseBranchNamesWorkspace,
    compareBaseRef,
    linkedIssue,
    linkedPR,
    linkedGitLabIssue,
    linkedGitLabMR,
    linkedWorkItem,
    note,
    name,
    repoId,
    selectedProjectGroup,
    selectedWorkspaceTarget,
    setNewWorkspaceDraft,
    taskSourceContext,
    tuiAgent
  ])

  useEffect(() => {
    if (isProjectGroupTarget || pendingInitialWorkspaceTarget) {
      return
    }
    // The default is the first listed project; a hidden one stays reachable only when named.
    const firstListed = pickerRepos(eligibleRepos)[0]
    if (!repoId && firstListed?.id) {
      setRepoId(firstListed.id)
    }
  }, [eligibleRepos, isProjectGroupTarget, pendingInitialWorkspaceTarget, repoId, setRepoId])

  useEffect(() => {
    if (!selectedProjectGroup) {
      return
    }
    if (repoId && folderSourceRepos.some((repo) => repo.id === repoId)) {
      return
    }
    setRepoId(folderSourceRepos[0]?.id ?? '')
  }, [folderSourceRepos, repoId, selectedProjectGroup, setRepoId])

  // Load presets before sparse mode: its Advanced dropdown is always visible.
  useEffect(() => {
    if (!repoId || !selectedRepoIsGit || selectedRepo?.connectionId) {
      return
    }
    if (sparsePresetsByRepo[repoId] !== undefined) {
      return
    }
    void fetchSparsePresets(repoId)
  }, [
    fetchSparsePresets,
    repoId,
    selectedRepo?.connectionId,
    selectedRepoIsGit,
    sparsePresetsByRepo
  ])
}
