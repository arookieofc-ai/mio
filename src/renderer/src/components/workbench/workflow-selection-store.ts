import type { WorkflowNodeDef } from './workflow-presets'
import { create } from 'zustand'
import type { ExecutionHostId } from '../../../../shared/execution-host/execution-host'

export type WorkflowTargetChoice = {
  repoId: string | null
  dirPath: string | null
  folderId?: string
  hostId?: ExecutionHostId
}

export function workflowTargetKey(
  host: ExecutionHostId,
  kind: 'folder' | 'repo' | 'path',
  id: string
): string {
  return JSON.stringify([host, kind, id])
}

export type WorkflowOverrides = Record<string, Record<string, WorkflowNodeDef[]>>
export function workflowCatalogKey(host: ExecutionHostId, path: string | null) {
  return JSON.stringify([host, path])
}

type WorkflowSelectionState = {
  overrides: WorkflowOverrides
  setOverride: (scope: string, id: string, nodes: WorkflowNodeDef[]) => void
  targetHostId?: ExecutionHostId
  selectedWorkflowId: string | null
  refreshToken: number
  targetRepoId: string | null
  targetFolderId: string | null
  targetDir: string | null
  setSelectedWorkflowId: (id: string | null) => void
  triggerWorkflowRefresh: () => void
  setTarget: (target: WorkflowTargetChoice) => void
}

export const useWorkflowSelectionStore = create<WorkflowSelectionState>((set) => ({
  overrides: {},
  setOverride: (scope, id, nodes) =>
    set((s) => ({
      overrides: { ...s.overrides, [scope]: { ...s.overrides[scope], [id]: nodes } }
    })),
  selectedWorkflowId: null,
  refreshToken: 0,
  targetRepoId: null,
  targetFolderId: null,
  targetDir: null,
  setSelectedWorkflowId: (id) => set({ selectedWorkflowId: id }),
  triggerWorkflowRefresh: () => set((s) => ({ refreshToken: s.refreshToken + 1 })),
  setTarget: ({ repoId, dirPath, folderId, hostId }) =>
    set((s) => ({
      targetRepoId: repoId,
      targetHostId: hostId,
      targetFolderId: folderId ?? null,
      targetDir: dirPath,
      refreshToken: s.refreshToken + 1
    }))
}))
