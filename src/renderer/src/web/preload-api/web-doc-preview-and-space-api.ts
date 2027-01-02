import type { PreloadApi } from '../../../../shared/desktop-api/api-types'
import type {
  DocPreviewCacheFileRequest,
  DocPreviewGrantRequest,
  DocPreviewResourceRequest
} from '../../../../shared/desktop-api/api/document-preview/doc-preview-api'
import type { DocPreviewFailure } from '../../../../shared/document-preview/doc-preview-scheme'
import type {
  WorkspaceSpaceAnalysis,
  WorkspaceSpaceAnalyzeInput,
  WorkspaceSpaceScanProgress
} from '../../../../shared/workspace-disk-space/workspace-space-types'
import { normalizeExecutionHostId } from '../../../../shared/execution-host/execution-host'
import { noopUnsubscribe } from './web-storage'
import { invokeNative, isTauriNativeHost, listenNative } from '../tauri-native-host'
import { analyzeTauriWorkspaceSpace } from './workspace-space-remote-scan'

/** Document preview APIs, with Tauri-native implementations where available. */
export function createWebDocPreviewApi(): NonNullable<PreloadApi['docPreview']> {
  if (isTauriNativeHost()) {
    return {
      mintGrant: (request: DocPreviewGrantRequest) =>
        invokeNative<{ grantId: string; url: string }>('mio_doc_preview_mint_grant', {
          request
        }),
      revokeGrant: (grantId: string) =>
        invokeNative<boolean>('mio_doc_preview_revoke_grant', { grantId }),
      authorizeDirectory: (grantId: string, relativePath: string) =>
        invokeNative<boolean>('mio_doc_preview_authorize_directory', {
          grantId,
          relativePath
        }),
      cacheFile: (request: DocPreviewCacheFileRequest) =>
        invokeNative<boolean>('mio_doc_preview_cache_file', { request }),
      onExternalLink: (callback) =>
        listenNative<{ browserPageId: string; url: string }>(
          'doc-preview:external-link',
          ({ url }) => callback({ url })
        ),
      onLoadFailure: (callback) =>
        listenNative<DocPreviewFailure>('doc-preview:load-failure', callback),
      onResourceRequested: (callback: (payload: DocPreviewResourceRequest) => void) =>
        listenNative<DocPreviewResourceRequest>('doc-preview:resource-requested', callback)
    }
  }
  return {
    mintGrant: async () => {
      throw new Error('Document previews are unavailable in the Tauri client.')
    },
    revokeGrant: () => Promise.resolve(false),
    authorizeDirectory: () => Promise.resolve(false),
    cacheFile: () => Promise.resolve(false),
    onExternalLink: () => noopUnsubscribe,
    onLoadFailure: (_callback: (payload: DocPreviewFailure) => void) => noopUnsubscribe,
    onResourceRequested: (_callback: (payload: DocPreviewResourceRequest) => void) =>
      noopUnsubscribe
  }
}

type WorkspaceSpaceRevealPayload = {
  worktreeId: string
  executionHostId?: string
}

/** Space uses a second Tauri WebviewWindow and app events for renderer-to-renderer messages. */
export function createWebWorkspaceSpaceApi(): NonNullable<PreloadApi['workspaceSpace']> {
  if (isTauriNativeHost()) {
    return {
      analyze: (input?: WorkspaceSpaceAnalyzeInput) => analyzeTauriWorkspaceSpace(input),
      getCachedAnalysis: () =>
        invokeNative<WorkspaceSpaceAnalysis | null>('mio_workspace_space_get_cached_analysis'),
      cancel: () => invokeNative<boolean>('mio_workspace_space_cancel'),
      onProgress: (callback: (progress: WorkspaceSpaceScanProgress) => void) =>
        listenNative<WorkspaceSpaceScanProgress>('workspace-space:progress', callback),
      openWindow: () => invokeNative('mio_workspace_space_open'),
      closeWindow: () => invokeNative('mio_workspace_space_close'),
      publishWindowState: (state: unknown) =>
        invokeNative('mio_workspace_space_publish_window_state', { state }),
      requestWindowState: () => invokeNative('mio_workspace_space_request_window_state'),
      onWindowStateRequested: (callback) =>
        listenNative<void>('workspace-space:window-state-requested', callback),
      onWindowClosed: (callback) => listenNative<void>('workspace-space:window-closed', callback),
      onWindowState: (callback) => listenNative<unknown>('workspace-space:window-state', callback),
      revealWorktree: (worktreeId, executionHostId) =>
        invokeNative('mio_workspace_space_reveal_worktree', {
          worktreeId,
          executionHostId
        }),
      onRevealWorktree: (callback) =>
        listenNative<WorkspaceSpaceRevealPayload>('workspace-space:reveal-worktree', (payload) =>
          callback(
            payload.worktreeId,
            normalizeExecutionHostId(payload.executionHostId) ?? undefined
          )
        ),
      requestWorktreeRefresh: () => invokeNative('mio_workspace_space_request_worktree_refresh'),
      onWorktreeRefreshRequested: (callback) =>
        listenNative<void>('workspace-space:worktree-refresh-requested', callback),
      publishWindowAnalysis: (analysis) =>
        invokeNative('mio_workspace_space_publish_window_analysis', { analysis }),
      onWindowAnalysis: (callback) =>
        listenNative<WorkspaceSpaceAnalysis>('workspace-space:window-analysis', callback)
    }
  }

  return {
    analyze: () => Promise.resolve({ ok: false, cancelled: true }),
    getCachedAnalysis: () => Promise.resolve(null),
    cancel: () => Promise.resolve(false),
    onProgress: () => noopUnsubscribe,
    openWindow: () => Promise.resolve(),
    closeWindow: () => Promise.resolve(),
    publishWindowState: () => Promise.resolve(),
    requestWindowState: () => Promise.resolve(),
    onWindowStateRequested: () => noopUnsubscribe,
    onWindowClosed: () => noopUnsubscribe,
    onWindowState: () => noopUnsubscribe,
    revealWorktree: () => Promise.resolve(),
    onRevealWorktree: () => noopUnsubscribe,
    requestWorktreeRefresh: () => Promise.resolve(),
    onWorktreeRefreshRequested: () => noopUnsubscribe,
    publishWindowAnalysis: () => Promise.resolve(),
    onWindowAnalysis: () => noopUnsubscribe
  }
}
