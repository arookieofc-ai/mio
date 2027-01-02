import { workspaceMethod } from '../method-by-permission'
import { defineStreamingMethod } from '../../core'
import { runFileWatchStream } from './file-watch-stream-lifecycle'
import { FILE_MUTATION_METHODS } from './files-mutation-methods'
import { dirListingPageCache } from './files-read-dir-page'
import { dirEntryOrderUsesModifiedTime } from '../../../../../shared/file-listing/file-name-sort'
import { FILE_STAGED_SAVE_METHODS } from './files-staged-save-methods'
import {
  assertDirListingWithinRemoteBudget,
  remoteFileContentBudget
} from './files-remote-content-budget'
import { limitQuickOpenSearchReplyBySerializedBytes } from '../../../../../shared/quick-open/quick-open-transport-budget'
import {
  FileOpen,
  FileWatch,
  WorktreeSelector
} from '../../../../../shared/rpc-contract/filesystem/files-target-params'
import { FILE_TERMINAL_ARTIFACT_METHODS } from './files-terminal-artifact-methods'
import {
  ChatImageRead,
  FilePathsExist,
  DocPreviewFileRead,
  DocPreviewFileReadChunk,
  FileListAll,
  FileOpenDiff,
  FileOpenTab,
  FilePathSearch,
  FileReadChunk,
  FileDirRead,
  FileTreePath,
  FileUnwatch,
  ResolveTerminalPath,
  ServerDirectoryBrowse
} from '../../../../../shared/rpc-contract/filesystem/files-params'
import { FILE_SEARCH_METHODS } from './files-search-methods'

let filesWatchSubscriptionSeq = 0

export const FILE_METHODS = [
  workspaceMethod('files.list', WorktreeSelector, async (params, { runtime, signal }) =>
    signal === undefined
      ? runtime.listMobileFiles(params.worktree)
      : runtime.listMobileFiles(params.worktree, { signal })
  ),
  workspaceMethod(
    'files.searchPaths',
    FilePathSearch,
    async (params, { runtime, signal, clientKind, requestId }) => {
      if (params.mode !== 'quick-open') {
        return runtime.searchMobileFilePaths(params.worktree, params.query, params.limit)
      }
      const result = await runtime.searchQuickOpenFilePaths(
        params.worktree,
        params.query,
        params.limit,
        params.excludePaths,
        signal,
        {
          includeIgnored: params.includeIgnored,
          followSymlinks: params.followSymlinks,
          ...(params.allowLegacyIncludeIgnored ? { allowLegacyIncludeIgnored: true } : {})
        }
      )
      const maxContentBytes = remoteFileContentBudget(clientKind, requestId)
      return maxContentBytes === undefined
        ? result
        : limitQuickOpenSearchReplyBySerializedBytes(result, maxContentBytes)
    }
  ),
  workspaceMethod('files.open', FileOpenTab, async (params, { runtime }) =>
    runtime.openMobileFile(
      params.worktree,
      params.relativePath,
      params.navigation ?? 'caller',
      ...(params.line === undefined ? [] : [{ line: params.line, column: params.column }])
    )
  ),
  workspaceMethod('files.openDiff', FileOpenDiff, async (params, { runtime }) =>
    runtime.openMobileDiff(
      params.worktree,
      params.relativePath,
      params.staged === true,
      params.navigation ?? 'caller',
      ...(params.oldPath ? ([params.oldPath] as const) : [])
    )
  ),
  workspaceMethod('files.read', FileOpen, async (params, { runtime }) =>
    runtime.readMobileFile(params.worktree, params.relativePath)
  ),
  workspaceMethod(
    'files.readDocPreview',
    DocPreviewFileRead,
    async (params, { runtime, clientKind, requestId }) =>
      runtime.readDocPreviewFile(
        params.worktree,
        params.relativePath,
        params.entryRelativePath,
        params.implicitRootRelativePath,
        params.authorizedRootRelativePaths,
        remoteFileContentBudget(clientKind, requestId)
      )
  ),
  workspaceMethod(
    'files.readDocPreviewChunk',
    DocPreviewFileReadChunk,
    async (params, { runtime }) =>
      runtime.readDocPreviewChunk(
        params.worktree,
        params.relativePath,
        params.entryRelativePath,
        params.implicitRootRelativePath,
        params.authorizedRootRelativePaths,
        params.offset,
        params.length,
        { media: params.media, streamHtml: params.streamHtml }
      )
  ),
  workspaceMethod(
    'files.resolveTerminalPath',
    ResolveTerminalPath,
    async (params, { runtime, clientId }) =>
      runtime.resolveTerminalPath(
        params.worktree,
        params.pathText,
        params.cwd ?? null,
        clientId,
        params.terminal ?? null,
        params.crossWorkspace === true,
        params.nativeChatContext ?? null
      )
  ),
  ...FILE_TERMINAL_ARTIFACT_METHODS,
  workspaceMethod(
    'files.readPreview',
    FileOpen,
    async (params, { runtime, clientKind, requestId }) => {
      const budget = remoteFileContentBudget(clientKind, requestId)
      return budget === undefined
        ? runtime.readFileExplorerPreview(params.worktree, params.relativePath)
        : runtime.readFileExplorerPreview(params.worktree, params.relativePath, budget)
    }
  ),
  workspaceMethod(
    'files.readChatImage',
    ChatImageRead,
    async (params, { runtime, clientKind, requestId }) =>
      runtime.readChatImagePreview(
        params.worktree,
        params.path,
        remoteFileContentBudget(clientKind, requestId)
      )
  ),
  workspaceMethod('files.readChunk', FileReadChunk, async (params, { runtime }) =>
    runtime.readFileExplorerChunk(
      params.worktree,
      params.relativePath,
      params.offset,
      params.length
    )
  ),
  workspaceMethod(
    'files.readDir',
    FileDirRead,
    async (params, { runtime, clientKind, requestId, connectionId }) => {
      const list = () =>
        runtime.readFileExplorerDir(params.worktree, params.relativePath, {
          followSymlinks: params.followSymlinks,
          includeModifiedTime:
            params.includeModifiedTime || dirEntryOrderUsesModifiedTime(params.order)
        })
      const budget = remoteFileContentBudget(clientKind, requestId)
      if (params.after === undefined && params.limit === undefined && params.order === undefined) {
        return assertDirListingWithinRemoteBudget(await list(), budget)
      }
      const page = await dirListingPageCache.readPage(connectionId, params, list)
      assertDirListingWithinRemoteBudget(page.entries, budget)
      return page
    }
  ),
  workspaceMethod('files.browseServerDir', ServerDirectoryBrowse, async (params, { runtime }) =>
    runtime.browseServerDir(params.path, { markGitRepos: params.markGitRepos })
  ),
  ...FILE_MUTATION_METHODS,
  ...FILE_STAGED_SAVE_METHODS,
  ...FILE_SEARCH_METHODS,
  workspaceMethod(
    'files.listAll',
    FileListAll,
    async (params, { runtime, clientKind, requestId, signal }) => {
      const maxContentBytes = remoteFileContentBudget(clientKind, requestId)
      return runtime.listRuntimeFiles(params.worktree, {
        ...(params.candidatePaths === undefined ? {} : { candidatePaths: params.candidatePaths }),
        excludePaths: params.excludePaths,
        ...(params.includeIgnored === undefined ? {} : { includeIgnored: params.includeIgnored }),
        ...(params.followSymlinks === undefined ? {} : { followSymlinks: params.followSymlinks }),
        ...(params.maxResults === undefined ? {} : { maxResults: params.maxResults }),
        ...(signal === undefined ? {} : { signal }),
        ...(maxContentBytes === undefined ? {} : { maxContentBytes })
      })
    }
  ),
  workspaceMethod('files.listMarkdownDocuments', WorktreeSelector, async (params, { runtime }) =>
    runtime.listRuntimeMarkdownDocuments(params.worktree)
  ),
  workspaceMethod('files.pathsExist', FilePathsExist, async (params, { runtime }) =>
    runtime.pathsExistRuntimeFiles(params.worktree, params.relativePaths)
  ),
  workspaceMethod('files.stat', FileTreePath, async (params, { runtime }) =>
    runtime.statRuntimeFile(params.worktree, params.relativePath)
  ),
  defineStreamingMethod({
    name: 'files.watch',
    permission: 'workspace',
    params: FileWatch,
    handler: async (params, { runtime, connectionId, signal }, emit) => {
      const seq = ++filesWatchSubscriptionSeq
      const subscriptionId = `files-watch-${connectionId ?? 'inproc'}-${seq}`
      await runFileWatchStream({
        runtime,
        worktree: params.worktree,
        batchCadence: params.batchCadence,
        connectionId,
        signal,
        subscriptionId,
        emit
      })
    }
  }),
  workspaceMethod('files.unwatch', FileUnwatch, async (params, { runtime }) => {
    await runtime.cleanupSubscriptionAndWait(params.subscriptionId)
    return { unsubscribed: true }
  })
]
