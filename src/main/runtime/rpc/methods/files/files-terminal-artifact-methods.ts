import { workspaceMethod } from '../method-by-permission'
import { remoteFileContentBudget } from './files-remote-content-budget'
import {
  TerminalArtifactFile,
  TerminalArtifactFileChunk,
  TerminalArtifactFileWrite
} from '../../../../../shared/rpc-contract/filesystem/files-terminal-artifact-params'

export const FILE_TERMINAL_ARTIFACT_METHODS = [
  workspaceMethod(
    'files.readTerminalArtifact',
    TerminalArtifactFile,
    async (params, { runtime, clientId }) =>
      runtime.readTerminalArtifactFile(
        params.worktree,
        params.grantId,
        params.absolutePath,
        clientId
      )
  ),
  workspaceMethod(
    'files.readTerminalArtifactPreview',
    TerminalArtifactFile,
    async (params, { runtime, clientId, clientKind, requestId }) => {
      const budget = remoteFileContentBudget(clientKind, requestId)
      return budget === undefined
        ? runtime.readTerminalArtifactPreview(
            params.worktree,
            params.grantId,
            params.absolutePath,
            clientId
          )
        : runtime.readTerminalArtifactPreview(
            params.worktree,
            params.grantId,
            params.absolutePath,
            clientId,
            budget
          )
    }
  ),
  workspaceMethod(
    'files.statTerminalArtifact',
    TerminalArtifactFile,
    async (params, { runtime, clientId }) =>
      runtime.statTerminalArtifact(params.worktree, params.grantId, params.absolutePath, clientId)
  ),
  workspaceMethod(
    'files.readTerminalArtifactChunk',
    TerminalArtifactFileChunk,
    async (params, { runtime, clientId }) =>
      runtime.readTerminalArtifactChunk(
        params.worktree,
        params.grantId,
        params.absolutePath,
        params.offset,
        params.length,
        clientId
      )
  ),
  workspaceMethod(
    'files.writeTerminalArtifact',
    TerminalArtifactFileWrite,
    async (params, { runtime, clientId }) =>
      runtime.writeTerminalArtifactFile(
        params.worktree,
        params.grantId,
        params.absolutePath,
        params.content,
        clientId
      )
  )
]
