import { useCallback } from 'react'
import { translate } from '@/i18n/i18n'
import { readEditorPanelFileContent } from './editor-panel-file-reads'
import type { OpenFile } from '@/store/slices/editor/types/open-file'
import {
  getConnectionIdForFile,
  isWorktreeConnectionResolved
} from '@/lib/workspace/ownership/connection-context'
import { useAppStore } from '@/store/index'
import { getRuntimeFileReadScope } from '@/runtime/files/runtime-file-routing'
import { readEditorCsvFileContent } from '../csv/preview/csv-file-content'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { requireRuntimeTargetForFileOwner } from '@/lib/files/access/file-owner-runtime-target'
import type { RuntimeWorkspaceFileRoute } from '@/lib/files/access/runtime-workspace-file-route'
import {
  WORKTREE_OWNER_NOT_READY_ERROR,
  type EditorPanelFileContentLoader,
  type UseEditorPanelFileContentLoaderParams
} from './editor-panel-content-types'
import {
  migrateRestoredEditorFileOwner,
  restoredOwnerMigrationErrorMessage
} from '../file-ownership/migrate-restored-editor-file-owner'
import { findRestoredEditorWorkspaceRuntimeOwner } from '../file-ownership/restored-editor-workspace-runtime-owner'
import { editorTabFileAccess, isClientLocalReadOnlyTab } from '@/lib/files/access/local-file-access'
import { placeRestoredExternalTab } from './restored-external-tab-placement'
import type { RuntimeFileReadArgs } from '@/runtime/files/runtime-file-client-types'
import { stampCleanTabDiskBaseline } from '../external-changes/editor-clean-tab-disk-baseline'
import { isOpenIdeaLibraryPath } from '../../../../../shared/editor/openidea-library-path'
import { readEditorLibrarySource } from './editor-library-source-read'
import {
  applyEditorFileLoadFailure,
  getEditorFileLoadFailureContent
} from '../external-changes/editor-deleted-file-reload'
import {
  acquireEditorFileOperation,
  isSameEditorFileOperationIdentity
} from '@/lib/editor/file-operations/editor-file-operation-owner'
import { whenFloatingWorkspacePathResolved } from './when-floating-workspace-path-resolved'
import {
  isEditorFileReadRequestCurrent,
  matchesEditorFileReadRequest
} from './editor-file-read-request-current'

export function useEditorPanelFileContentLoader({
  fileLoadRetryAttemptsRef,
  fileReadGenerationCounterRef,
  fileReadGenerationRef,
  openFilesRef,
  outstandingFileReadsRef,
  setFileContents
}: UseEditorPanelFileContentLoaderParams): EditorPanelFileContentLoader {
  return useCallback<EditorPanelFileContentLoader>(
    async (filePath, id, worktreeId, relativePath, options) => {
      const generation = ++fileReadGenerationCounterRef.current
      fileReadGenerationRef.current[id] = generation
      outstandingFileReadsRef.current[id] = generation
      let readConnectionId: string | undefined
      let acquisition: ReturnType<typeof acquireEditorFileOperation> | null = null
      let requestedFile: OpenFile | undefined
      let requiredLive = false
      const matchesRequest = (file: OpenFile): boolean =>
        matchesEditorFileReadRequest(file, { filePath, worktreeId, relativePath })
      const requestCurrent = (): boolean =>
        isEditorFileReadRequestCurrent({
          id,
          generation,
          generationByFileId: fileReadGenerationRef.current,
          request: { filePath, worktreeId, relativePath },
          requestedFile,
          requiredLive,
          sameIdentity: isSameEditorFileOperationIdentity,
          assertOperationCurrent: () => acquisition?.assertCurrent()
        })
      try {
        await whenFloatingWorkspacePathResolved(worktreeId)
        const liveAtStart = useAppStore.getState().openFiles.find((file) => file.id === id)
        const restoredOpenFile = liveAtStart ?? openFilesRef.current.find((file) => file.id === id)
        requestedFile = restoredOpenFile
        requiredLive = liveAtStart !== undefined
        if (restoredOpenFile && !matchesRequest(restoredOpenFile)) {
          return
        }
        if (isOpenIdeaLibraryPath(filePath)) {
          const content = await readEditorLibrarySource(restoredOpenFile)
          setFileContents((prev) => (requestCurrent() ? { ...prev, [id]: content } : prev))
          return
        }
        const resolvedConnectionId = getConnectionIdForFile(worktreeId ?? null, filePath)
        const connectionId = resolvedConnectionId ?? undefined
        const isLiveTailLogTab =
          restoredOpenFile?.readOnly === true && restoredOpenFile.liveTail === true
        // Client-local tabs must not inherit workspace SSH/runtime ownership; explicit stamps still route.
        const isClientLocalTab = restoredOpenFile
          ? isClientLocalReadOnlyTab(restoredOpenFile)
          : false
        let readTarget: RuntimeClientTarget =
          isClientLocalTab && restoredOpenFile?.runtimeEnvironmentId === undefined
            ? { kind: 'local' }
            : requireRuntimeTargetForFileOwner(
                useAppStore.getState(),
                worktreeId,
                restoredOpenFile?.runtimeEnvironmentId
              )
        const readOwnerEnvironmentId =
          readTarget.kind === 'environment' ? readTarget.environmentId : undefined
        readConnectionId = connectionId
        let readGrantId = restoredOpenFile?.terminalArtifactGrantId
        let readGrantPairing: number | undefined
        // Re-owning re-keys the tab, which starts a fresh load under the new owner.
        const reownRestoredFile = async (
          route: RuntimeWorkspaceFileRoute,
          runtimeEnvironmentId: string | null
        ): Promise<void> => {
          const migration = await migrateRestoredEditorFileOwner(id, route, runtimeEnvironmentId)
          if (!migration.ok) {
            throw new Error(restoredOwnerMigrationErrorMessage(migration.reason))
          }
          if (fileReadGenerationRef.current[id] !== generation) {
            return
          }
          fileReadGenerationRef.current[id] = ++fileReadGenerationCounterRef.current
          setFileContents((prev) => {
            const next = { ...prev }
            delete next[id]
            return next
          })
        }
        const workspaceRuntimeOwner =
          restoredOpenFile && !isClientLocalTab
            ? findRestoredEditorWorkspaceRuntimeOwner(
                useAppStore.getState(),
                restoredOpenFile,
                worktreeId
              )
            : null
        if (workspaceRuntimeOwner) {
          await reownRestoredFile(
            workspaceRuntimeOwner.route,
            workspaceRuntimeOwner.runtimeEnvironmentId
          )
          return
        }
        if (
          !isClientLocalTab &&
          resolvedConnectionId === undefined &&
          !readOwnerEnvironmentId &&
          !isWorktreeConnectionResolved(worktreeId ?? null)
        ) {
          // Unhydrated owners may be remote; fail retryably rather than turning a bad client-local read into terminal access denial.
          throw new Error(WORKTREE_OWNER_NOT_READY_ERROR)
        }
        if (restoredOpenFile) {
          const placement = await placeRestoredExternalTab({
            restoredOpenFile,
            filePath,
            worktreeId,
            isClientLocalTab,
            connectionId,
            readOwnerEnvironmentId,
            readTarget,
            readGrantId,
            readConnectionId
          })
          if (placement.action === 'reown') {
            await reownRestoredFile(placement.route, placement.runtimeEnvironmentId)
            return
          }
          readConnectionId = placement.readConnectionId
          readGrantId = placement.readGrantId
          if (placement.action === 'placed') {
            readGrantPairing = placement.readGrantPairing
          }
        }
        acquisition =
          liveAtStart && !isClientLocalTab
            ? acquireEditorFileOperation(useAppStore.getState, liveAtStart)
            : null
        if (acquisition) {
          readTarget = acquisition.context.target
          readConnectionId = acquisition.context.connectionId
        }
        const readScope = getRuntimeFileReadScope(readTarget, readConnectionId)
        const access = restoredOpenFile
          ? editorTabFileAccess(useAppStore.getState(), restoredOpenFile)
          : undefined
        const allowPagedPreview =
          !restoredOpenFile?.isDirty &&
          (!/\.(csv|tsv)$/i.test(filePath) || useAppStore.getState().editorDrafts[id] === undefined)
        // Keep file authorization and editable drafts isolated between concurrent reads.
        const readArgs: RuntimeFileReadArgs = {
          target: readTarget,
          filePath,
          relativePath: restoredOpenFile?.relativePath ?? relativePath,
          worktreeId,
          connectionId: readConnectionId,
          expectedExternalSshTargetId: restoredOpenFile?.externalSshTargetId,
          includeLocalLogMetadata: isLiveTailLogTab,
          access,
          terminalArtifactGrantId: readGrantId,
          expectedEnvironmentPairingRevision: readGrantPairing,
          pageOversizedBinary: true,
          ...(options?.wakeWslDistro ? { wakeWslDistro: true } : {})
        }
        const readPathKey = `${readScope ?? ''}::${filePath}`
        const key = `${readPathKey}::${JSON.stringify(acquisition?.provenance)}::${access?.kind ?? ''}${allowPagedPreview ? '' : '::editable'}${options?.wakeWslDistro ? '::wake' : ''}`
        const result = await readEditorPanelFileContent(key, options, () =>
          readEditorCsvFileContent(readArgs, allowPagedPreview)
        )
        if (!requestCurrent()) {
          return
        }
        if (result.csvPreview && useAppStore.getState().editorDrafts[id] !== undefined) {
          throw new Error(
            translate(
              'auto.components.editor.EditorPanel.csvGrewTooLarge',
              'CSV grew too large for editing. Your draft has been kept; reopen the file to preview it.'
            )
          )
        }
        if (result.csvPreview || restoredOpenFile?.csvPreviewOnly) {
          useAppStore.getState().setCsvPreviewOnly(id, Boolean(result.csvPreview))
        }
        delete fileLoadRetryAttemptsRef.current[id]
        const servedGrantId = result.terminalArtifactGrantId
        const state = useAppStore.getState()
        const tabGrantId = state.openFiles.find((file) => file.id === id)?.terminalArtifactGrantId
        // Why: the read renews a lapsed grant; keep the tab on it, as a save that renews one does. A
        // read-only copy stays off the tab, as a read-only grant does, so the next read still says so.
        if (
          servedGrantId &&
          !result.readOnly &&
          tabGrantId === readGrantId &&
          tabGrantId &&
          servedGrantId !== tabGrantId
        ) {
          state.setTerminalArtifactGrant(id, servedGrantId)
        }
        // Why: a bytes custom editor pages a binary file on the same route, a granted one through the grant that served it.
        const byteSource = result.isBinary
          ? servedGrantId
            ? { ...readArgs, terminalArtifactGrantId: servedGrantId }
            : readArgs
          : null
        const loaded = byteSource ? { ...result, byteSource } : result
        setFileContents((prev) => (requestCurrent() ? { ...prev, [id]: loaded } : prev))
        stampCleanTabDiskBaseline(id, result)
      } catch (err) {
        if (!requestCurrent()) {
          return
        }
        const failure = getEditorFileLoadFailureContent(
          useAppStore.getState(),
          worktreeId,
          readConnectionId,
          err
        )
        applyEditorFileLoadFailure({
          error: err,
          fileId: id,
          filePath,
          tabs: openFilesRef.current,
          failure,
          setFileContents: (update) =>
            setFileContents((prev) =>
              requestCurrent() ? (typeof update === 'function' ? update(prev) : update) : prev
            )
        })
      } finally {
        if (outstandingFileReadsRef.current[id] === generation) {
          delete outstandingFileReadsRef.current[id]
        }
      }
    },
    [
      fileLoadRetryAttemptsRef,
      fileReadGenerationCounterRef,
      fileReadGenerationRef,
      openFilesRef,
      outstandingFileReadsRef,
      setFileContents
    ]
  )
}
