import { OPENIDEA_STRUCTURAL_METHODS } from './openidea-structural'
import { OPENIDEA_TEST_NAVIGATION_METHODS } from './openidea-test-navigation'
import { OPENIDEA_SAVE_TEXT_METHODS } from './openidea-save-text'
import { OPENIDEA_LIBRARY_SOURCE_METHODS } from './openidea-library-source'
import { OpenIdeaFileHistoryParams } from '../../../../../shared/rpc-contract/editor/openidea-file-history'
import { readOpenIdeaFileHistory } from '../../../../editor/openidea/openidea-file-history'
import { OpenIdeaProblemsParams } from '../../../../../shared/rpc-contract/editor/openidea-problems'
import { inspectProjectProblems } from '../../../../editor/openidea/openidea-project-problems'
import { OpenIdeaFileUsagesParams } from '../../../../../shared/rpc-contract/editor/openidea-file-usages'
import { readOpenIdeaFileUsages } from '../../../../editor/openidea/openidea-file-usages'
import { OpenIdeaFileMoveParams } from '../../../../../shared/rpc-contract/editor/openidea-file-move'
import { runFileMove } from '../../../../editor/openidea/openidea-file-move'
import {
  OpenIdeaToolReadParams,
  OpenIdeaToolInstallParams
} from '../../../../../shared/rpc-contract/editor/openidea-tools'
import {
  readProjectTools,
  readToolInstall,
  manageToolInstall
} from '../../../../editor/openidea/openidea-project-tools'
import { realpath } from 'node:fs/promises'
import { OPENIDEA_DEBUG_METHODS } from './openidea-debug'
import { EDITOR_INLINE_EDIT_METHODS } from './editor-inline-edit'
import { EDITOR_CONTEXT_METHODS } from './editor-context'
import { OPENIDEA_DIRECTORY_COMPARE_METHODS } from './openidea-directory-compare'
import { OpenIdeaDocumentParams } from '../../../../../shared/rpc-contract/editor/openidea-document'
import { rpcCallerOperationKey } from '../../callers/rpc-caller-identity'
import { runProjectOperation } from '../../../../editor/openidea/openidea-project-run'
import {
  OpenIdeaRunParams,
  OpenIdeaTrustRunProject
} from '../../../../../shared/rpc-contract/editor/openidea-run'
import { resolveEditorFile, resolveOpenIdeaWorkspace } from './openidea-workspace'
import { searchOpenIdeaSymbols } from '../../../../editor/openidea/openidea-project-symbols'
import {
  OpenIdeaCompletionParams,
  OpenIdeaSymbolSearchParams
} from '../../../../../shared/rpc-contract/editor/openidea-params'
import { configuredOpenIdeaServer } from '../../../../editor/openidea/openidea-server'
import {
  acquireOpenIdeaProject,
  openIdeaProjectUsage,
  completeOpenIdeaSnapshot,
  runOpenIdeaDocumentOperation
} from '../../../../editor/openidea/openidea-project'
import { defineMethod } from '../../core'

export const OPENIDEA_METHODS = [
  ...OPENIDEA_DEBUG_METHODS,
  ...EDITOR_INLINE_EDIT_METHODS,
  ...EDITOR_CONTEXT_METHODS,
  ...OPENIDEA_DIRECTORY_COMPARE_METHODS,
  ...OPENIDEA_TEST_NAVIGATION_METHODS,
  ...OPENIDEA_SAVE_TEXT_METHODS,
  ...OPENIDEA_LIBRARY_SOURCE_METHODS,
  ...OPENIDEA_STRUCTURAL_METHODS,
  defineMethod({
    name: 'editor.openIdeaStatus',
    permission: 'workspace',
    params: null,
    handler: async () => ({
      configured: Boolean(await configuredOpenIdeaServer()),
      documentProtocol: 1,
      navigationProtocol: 1,
      testNavigationProtocol: 2,
      semanticViewsProtocol: 7,
      renameProtocol: 1,
      quickFixProtocol: 3,
      changeSignatureProtocol: 1,
      fileHistoryProtocol: 1,
      documentActionsProtocol: 1,
      fileMoveProtocol: 1,
      fileUsagesProtocol: 1,
      workspaceReplaceProtocol: 1,
      structuralSearchProtocol: 1,
      directoryCompareProtocol: 1,
      toolsProtocol: 1,
      serviceInstallProtocol: 1,
      dataBreakpointsProtocol: 1,
      restartFrameProtocol: 1,
      debugPresetsProtocol: 1,
      debugProtocol: 1
    })
  }),
  defineMethod({
    name: 'editor.fileUsages',
    permission: 'workspace',
    params: OpenIdeaFileUsagesParams,
    handler: async ({ worktree, expectedRoot, relativePath }, ctx) => {
      const binary = await configuredOpenIdeaServer()
      const owner = await resolveOpenIdeaWorkspace(ctx, worktree)
      if (!binary || owner.root !== (await realpath(expectedRoot))) {
        return { kind: 'unavailable' }
      }
      return readOpenIdeaFileUsages(binary, owner, relativePath, ctx.signal)
    }
  }),
  defineMethod({
    name: 'editor.refactorFileMove',
    permission: 'workspace',
    params: OpenIdeaFileMoveParams,
    handler: async ({ worktree, expectedRoot, operation }, ctx) => {
      const owner = await resolveOpenIdeaWorkspace(ctx, worktree)
      if (owner.root !== (await realpath(expectedRoot))) {
        throw new Error('The workspace directory changed.')
      }
      const binary = await configuredOpenIdeaServer()
      if (!binary) {
        throw new Error('The workspace IDE service is unavailable.')
      }
      return runFileMove(binary, owner, operation)
    }
  }),
  defineMethod({
    name: 'editor.trustRunProject',
    permission: 'host-admin',
    params: OpenIdeaTrustRunProject,
    handler: async ({ worktree, expectedRoot }, ctx) => {
      const binary = await configuredOpenIdeaServer()
      const owner = await resolveOpenIdeaWorkspace(ctx, worktree)
      if (!binary || owner.root !== expectedRoot) {
        throw new Error('The project changed. Refresh its trust status.')
      }
      const held = await acquireOpenIdeaProject(binary, owner.root, owner.caller)
      try {
        await held.server.invoke('project_trust_set', {
          path: owner.root,
          trusted: true,
          folder: false
        })
        return { trusted: true }
      } finally {
        held.release()
      }
    }
  }),
  defineMethod({
    name: 'editor.projectTools',
    permission: 'workspace',
    params: OpenIdeaToolReadParams,
    handler: async ({ worktree, handle, usage }, ctx) => {
      const owner = await resolveOpenIdeaWorkspace(ctx, worktree)
      if (usage) {
        return openIdeaProjectUsage(owner.root, owner.caller)
      }
      if (handle) {
        return readToolInstall(owner, handle)
      }
      const binary = await configuredOpenIdeaServer()
      return readProjectTools(binary, owner)
    }
  }),
  defineMethod({
    name: 'editor.installProjectTool',
    permission: 'host-admin',
    params: OpenIdeaToolInstallParams,
    handler: async ({ worktree, operation }, ctx) => {
      const owner = await resolveOpenIdeaWorkspace(ctx, worktree)
      const binary = await configuredOpenIdeaServer()
      return manageToolInstall(binary, owner, operation)
    }
  }),
  defineMethod({
    name: 'editor.projectProblems',
    permission: 'workspace',
    params: OpenIdeaProblemsParams,
    handler: async ({ worktree, operation }, ctx) => {
      const owner = await resolveOpenIdeaWorkspace(ctx, worktree)
      const binary = await configuredOpenIdeaServer()
      if (!binary) {
        throw new Error('Configure the IDE service on this workspace host to inspect code.')
      }
      return inspectProjectProblems(binary, owner, operation)
    }
  }),
  defineMethod({
    name: 'editor.projectRun',
    permission: 'workspace',
    params: OpenIdeaRunParams,
    handler: async ({ worktree, operation }, ctx) => {
      const binary = await configuredOpenIdeaServer()
      if (!binary) {
        throw new Error('Configure OpenIDEA on the workspace host to run projects.')
      }
      return runProjectOperation(binary, await resolveOpenIdeaWorkspace(ctx, worktree), operation)
    }
  }),
  defineMethod({
    name: 'editor.projectSymbols',
    permission: 'workspace',
    params: OpenIdeaSymbolSearchParams,
    handler: async ({ worktree, query }, ctx) => {
      const binary = await configuredOpenIdeaServer()
      if (!binary) {
        throw new Error('OpenIDEA server is not configured on this host')
      }
      const { root, caller } = await resolveOpenIdeaWorkspace(ctx, worktree)
      return searchOpenIdeaSymbols(binary, root, caller, query)
    }
  }),
  defineMethod({
    name: 'editor.complete',
    permission: 'workspace',
    params: OpenIdeaCompletionParams,
    handler: async (params, { runtime, caller }) => {
      if (!caller) {
        throw new Error('Editor document owner unavailable')
      }
      const { binary, root, file } = await resolveEditorFile(runtime, params)
      return completeOpenIdeaSnapshot(
        binary,
        root,
        file,
        params.text,
        params.pos,
        rpcCallerOperationKey(caller),
        params.mode
      )
    }
  }),
  defineMethod({
    name: 'editor.fileHistory',
    permission: 'workspace',
    params: OpenIdeaFileHistoryParams,
    handler: async (params, { runtime, caller }) => {
      if (!caller) {
        throw new Error('Editor history owner unavailable')
      }
      const { binary, root, file } = await resolveEditorFile(runtime, params)
      return readOpenIdeaFileHistory(
        binary,
        root,
        file,
        rpcCallerOperationKey(caller),
        params.operation
      )
    }
  }),
  defineMethod({
    name: 'editor.document',
    permission: 'workspace',
    params: OpenIdeaDocumentParams,
    handler: async (params, { runtime, caller }) => {
      if (!caller) {
        throw new Error('Editor document owner unavailable')
      }
      const { binary, root, file, workspace } = await resolveEditorFile(
        runtime,
        params,
        params.operation.kind === 'close'
          ? 'closing'
          : 'ticket' in params.operation
            ? 'ticket'
            : 'existing'
      )
      return runOpenIdeaDocumentOperation(
        binary,
        root,
        file,
        rpcCallerOperationKey(caller),
        params.operation,
        workspace,
        params.mode
      )
    }
  })
]
