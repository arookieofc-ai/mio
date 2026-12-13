import { useAppStore } from '@/store/index'
import type { OpenFile } from '@/store/slices/editor/types/open-file'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { RuntimeWorkspaceFileRoute } from '@/lib/files/access/runtime-workspace-file-route'
import {
  LOCAL_EXECUTION_HOST_ID,
  toRuntimeExecutionHostId,
  toSshExecutionHostId
} from '../../../../../shared/execution-host/execution-host'
import { placeAbsoluteTab } from '../file-ownership/absolute-tab-placement'

export type RestoredExternalTabPlacement =
  | { action: 'none'; readConnectionId: string | undefined; readGrantId: string | undefined }
  | { action: 'reown'; route: RuntimeWorkspaceFileRoute; runtimeEnvironmentId: string | null }
  | {
      action: 'placed'
      readConnectionId: string | undefined
      readGrantId: string | undefined
      readGrantPairing: number | undefined
    }

export async function placeRestoredExternalTab(args: {
  restoredOpenFile: OpenFile
  filePath: string
  worktreeId: string | undefined
  isClientLocalTab: boolean
  connectionId: string | undefined
  readOwnerEnvironmentId: string | undefined
  readTarget: RuntimeClientTarget
  readGrantId: string | undefined
  readConnectionId: string | undefined
}): Promise<RestoredExternalTabPlacement> {
  const {
    restoredOpenFile,
    filePath,
    worktreeId,
    isClientLocalTab,
    connectionId,
    readOwnerEnvironmentId,
    readGrantId
  } = args
  let { readTarget, readConnectionId } = args
  if (restoredOpenFile.filePath !== filePath || restoredOpenFile.relativePath !== filePath) {
    return { action: 'none', readConnectionId, readGrantId }
  }
  // Absolute paths in SSH workspaces belong to their resolved host, including legacy tabs without terminal-link stamps.
  const externalSshOwnerId =
    restoredOpenFile.externalSshTargetId?.trim() || (isClientLocalTab ? undefined : connectionId)
  const runtimeEnvironmentId = isClientLocalTab ? undefined : readOwnerEnvironmentId
  if (isClientLocalTab) {
    readConnectionId = undefined
  } else {
    const executionHostId = externalSshOwnerId
      ? toSshExecutionHostId(externalSshOwnerId)
      : runtimeEnvironmentId
        ? toRuntimeExecutionHostId(runtimeEnvironmentId)
        : LOCAL_EXECUTION_HOST_ID
    const placement = await placeAbsoluteTab({
      state: useAppStore.getState(),
      worktreeId,
      tab: { ...restoredOpenFile, terminalArtifactGrantId: readGrantId },
      executionHostId,
      readTarget,
      runtimeEnvironmentId
    })
    if (placement.kind === 'move') {
      return {
        action: 'reown',
        route: placement.route,
        runtimeEnvironmentId: runtimeEnvironmentId ?? null
      }
    }
    if (placement.kind === 'grant') {
      // Why: a read-only grant stays off the tab, so its save asks the host again and is refused.
      if (!placement.readOnly) {
        useAppStore.getState().setTerminalArtifactGrant(restoredOpenFile.id, placement.grantId)
      }
      if (!externalSshOwnerId) {
        readConnectionId = undefined
      }
      return {
        action: 'placed',
        readConnectionId,
        readGrantId: placement.grantId,
        readGrantPairing: placement.pairing
      }
    }
    if (!externalSshOwnerId) {
      readConnectionId = undefined
    }
  }
  return { action: 'none', readConnectionId, readGrantId }
}
