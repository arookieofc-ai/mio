import { openWorkflowRun } from './open-workflow-run'
import { projectWorkflowInput, startProjectWorkflow } from './project-workflow-start'
import type { FolderWorkspace } from '../../../../shared/folder-workspaces/folder-workspace-types'
import { folderWorkspaceKey } from '../../../../shared/workspace/identity/workspace-scope'
import { useRef, useState } from 'react'
import type { ExecutionHostId } from '../../../../shared/execution-host/execution-host'
import type { HarnessPolicy } from '../../../../shared/harness/harness-policy'
import { createNonSecureContextUuid } from '../../../../shared/identifiers/non-secure-context-uuid'
import type { Repo } from '../../../../shared/repository/repo-types'
import { getRepoMainWorktreeId } from '../../../../shared/worktree/id'
import type { Worktree } from '../../../../shared/worktree/types'
import type { WorkflowAgentSelection } from './workflow-agent-turn'
import type { WorkflowNodeDef, WorkflowPreset } from './workflow-presets'

async function executeProjectWorkflowStart({
  workspaceId,
  host,
  preset,
  prompt,
  selection,
  harnessPolicy,
  detectedVerifyCommand,
  labelOf,
  nameOf,
  requestRef,
  busyRef,
  setStarting,
  setError
}: {
  workspaceId: string
  host: ExecutionHostId
  preset: WorkflowPreset
  prompt: string
  selection: WorkflowAgentSelection
  harnessPolicy: HarnessPolicy
  detectedVerifyCommand?: string | null
  labelOf: (node: WorkflowNodeDef) => string
  nameOf: (preset: WorkflowPreset) => string
  requestRef: { current: { key: string; id: string } | null }
  busyRef: { current: boolean }
  setStarting: (starting: boolean) => void
  setError: (error: string) => void
}): Promise<boolean> {
  busyRef.current = true
  setStarting(true)
  setError('')
  try {
    const input = projectWorkflowInput({
      workspaceId,
      preset,
      prompt,
      selection,
      harnessPolicy,
      detectedVerifyCommand,
      labelOf,
      nameOf
    })
    const key = JSON.stringify(input)
    const id =
      requestRef.current?.key === key ? requestRef.current.id : createNonSecureContextUuid()
    requestRef.current = { key, id }
    const run = await startProjectWorkflow(host, input, id)
    requestRef.current = null
    openWorkflowRun(host, run)
    return true
  } catch (cause) {
    setError(cause instanceof Error ? cause.message : String(cause))
    return false
  } finally {
    busyRef.current = false
    setStarting(false)
  }
}

export function useProjectWorkflowStart({
  selectedRepo,
  selectedFolder,
  activeWorktree,
  rootPath,
  startFolderWorkflow,
  host,
  harnessPolicy,
  detectedVerifyCommand,
  labelOf,
  nameOf
}: {
  selectedRepo?: Repo | null
  selectedFolder?: FolderWorkspace
  activeWorktree?: Worktree | null
  rootPath?: string | null
  startFolderWorkflow: (
    preset: WorkflowPreset,
    prompt: string,
    selection: WorkflowAgentSelection
  ) => void
  host: ExecutionHostId
  harnessPolicy: HarnessPolicy
  detectedVerifyCommand?: string | null
  labelOf: (node: WorkflowNodeDef) => string
  nameOf: (preset: WorkflowPreset) => string
}) {
  const [starting, setStarting] = useState(false)
  const [error, setError] = useState('')
  const busy = useRef(false)
  const request = useRef<{ key: string; id: string } | null>(null)

  async function start(preset: WorkflowPreset, prompt: string, selection: WorkflowAgentSelection) {
    if (!selectedRepo && !selectedFolder) {
      if (
        preset.configurationError ||
        preset.regression ||
        preset.id === 'bugfix' ||
        preset.projectVerify
      ) {
        setError(
          preset.configurationError ??
            'Open the Git project as a Mio workspace to verify the defect.'
        )
        return false
      }
      startFolderWorkflow(preset, prompt, selection)
      return true
    }
    if (busy.current) {
      return false
    }
    const workspaceId = selectedFolder
      ? folderWorkspaceKey(selectedFolder.id)
      : selectedRepo &&
          activeWorktree?.repoId === selectedRepo.id &&
          activeWorktree.path === rootPath
        ? activeWorktree.id
        : selectedRepo && getRepoMainWorktreeId(selectedRepo)
    if (!workspaceId) {
      return false
    }
    return await executeProjectWorkflowStart({
      workspaceId,
      host,
      preset,
      prompt,
      selection,
      harnessPolicy,
      detectedVerifyCommand,
      labelOf,
      nameOf,
      requestRef: request,
      busyRef: busy,
      setStarting,
      setError
    })
  }
  return { start, starting, error }
}
