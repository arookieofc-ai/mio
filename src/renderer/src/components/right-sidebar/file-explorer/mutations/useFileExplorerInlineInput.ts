import { useConfirmationDialog } from '@/components/dismiss/confirmation/confirmation-dialog-context'
import { useCallback, useEffect, useMemo, useRef, type Dispatch, type SetStateAction } from 'react'
import type React from 'react'
import { toast } from 'sonner'
import { useAppStore } from '@/store/index'
import { initialContentForNewFile } from '../../../../../../shared/editor/notebooks/new-ipynb-content'
import { detectLanguage } from '../../../../../../shared/editor-language/editor-language-detect'
import { getUtf8ByteLength } from '../../../../../../shared/text/utf8-byte-limits'
import { basename, dirname, joinPath } from '@/lib/path'
import { extractIpcErrorMessage, renameFileOnDisk } from '@/lib/editor/file-operations/rename-file'
import type { InlineInput } from './file-explorer-inline-input-row'
import type { TreeNode } from '../tree/file-explorer-types'
import {
  getFileExplorerRowDepth,
  type FileExplorerRowProjection
} from '../tree/file-explorer-row-projection'
import { commitFileExplorerOp } from './fileExplorerUndoRedo'
import {
  createRuntimePath,
  deleteRuntimePath
} from '@/runtime/files/mutations/runtime-file-mutation-client'
import {
  captureFileExplorerOperationGuard,
  getFileExplorerOperationOwner
} from '../navigation/file-explorer-operation-owner'
import { getFileExplorerDeletionEditors } from './file-explorer-deletion-editors'
import {
  isMissingRuntimePathError,
  statRuntimePath
} from '@/runtime/files/metadata/runtime-file-metadata-client'
import { readRuntimeDirectory } from '@/runtime/files/reads/runtime-directory-read'
import { readWorktreeFileContent } from '@/runtime/files/reads/runtime-file-read-client'
import type { RuntimeFileOperationArgs } from '@/runtime/files/runtime-file-client-types'
import { translate } from '@/i18n/i18n'
import { runtimeTargetEnvironmentId } from '@/runtime/rpc/targets/runtime-client-target'

type UseFileExplorerInlineInputParams = {
  activeWorktreeId: string | null
  inlineInput: InlineInput | null
  setInlineInput: Dispatch<SetStateAction<InlineInput | null>>
  worktreePath: string | null
  displayRootPath?: string | null
  expanded: Set<string>
  rowProjection: FileExplorerRowProjection
  scrollRef: React.RefObject<HTMLDivElement | null>
  refreshDir: (dirPath: string) => Promise<void>
}

type UseFileExplorerInlineInputResult = {
  inlineInput: InlineInput | null
  inlineInputIndex: number
  startNew: (type: 'file' | 'folder', parentPath: string, depth: number) => void
  startRename: (node: TreeNode) => void
  dismissInlineInput: () => void
  handleInlineSubmit: (value: string) => void
}

// Why: a new notebook holds a template, so a non-empty file may still be only what the create wrote.
async function holdsOnlyCreatedContent(
  context: RuntimeFileOperationArgs,
  path: string,
  size: number
): Promise<boolean> {
  if (size === 0) {
    return true
  }
  const initial = initialContentForNewFile(basename(path))
  if (size !== getUtf8ByteLength(initial)) {
    return false
  }
  const read = await readWorktreeFileContent(context, path)
  return !read.isBinary && read.content === initial
}

/** Undo of a create may remove only what the create made, never content added since. */
async function createdPathState(
  context: RuntimeFileOperationArgs,
  path: string,
  kind: 'file' | 'directory'
): Promise<'empty' | 'missing'> {
  let state: 'empty' | 'nonEmpty'
  try {
    // Why: compare bytes first; a matching size is the only case that needs the template read.
    if (kind === 'directory') {
      state = (await readRuntimeDirectory(context, path)).length === 0 ? 'empty' : 'nonEmpty'
    } else {
      const stat = await statRuntimePath(context, path)
      state =
        !stat.isDirectory && (await holdsOnlyCreatedContent(context, path, stat.size))
          ? 'empty'
          : 'nonEmpty'
    }
  } catch (error) {
    if (isMissingRuntimePathError(error)) {
      return 'missing'
    }
    throw error
  }
  const appState = useAppStore.getState()
  if (
    state === 'nonEmpty' ||
    (kind === 'file' &&
      getFileExplorerDeletionEditors(appState, appState.openFiles, path, context).some(
        (file) => file.isDirty
      ))
  ) {
    throw new Error(
      translate(
        'components.toastFallbacks.undoCreateKeptContent',
        "'{{name}}' has content added after it was created, so Undo kept it.",
        { name: basename(path) }
      )
    )
  }
  return state
}

/** Positions creation input under the displayed root while retaining true workspace paths for edits and undo. */
export function useFileExplorerInlineInput({
  activeWorktreeId,
  inlineInput,
  setInlineInput,
  worktreePath,
  displayRootPath = worktreePath,
  expanded,
  rowProjection,
  scrollRef,
  refreshDir
}: UseFileExplorerInlineInputParams): UseFileExplorerInlineInputResult {
  const confirmRefactor = useConfirmationDialog()
  const toggleDir = useAppStore((s) => s.toggleDir)
  const openFile = useAppStore((s) => s.openFile)
  const scrollFocusFrameRef = useRef<number | null>(null)

  const cancelScrollFocusFrame = useCallback((): void => {
    if (scrollFocusFrameRef.current === null) {
      return
    }
    cancelAnimationFrame(scrollFocusFrameRef.current)
    scrollFocusFrameRef.current = null
  }, [])

  useEffect(() => cancelScrollFocusFrame, [cancelScrollFocusFrame])

  const scheduleScrollFocus = useCallback((): void => {
    cancelScrollFocusFrame()
    scrollFocusFrameRef.current = requestAnimationFrame(() => {
      scrollFocusFrameRef.current = null
      scrollRef.current?.focus()
    })
  }, [cancelScrollFocusFrame, scrollRef])

  const inlineInputIndex = useMemo(() => {
    if (!inlineInput || inlineInput.type === 'rename') {
      return -1
    }
    return rowProjection.getInsertIndexAfterSubtree(inlineInput.parentPath, displayRootPath)
  }, [inlineInput, rowProjection, displayRootPath])

  const startNew = useCallback(
    (type: 'file' | 'folder', parentPath: string, depth: number) => {
      if (activeWorktreeId && parentPath !== displayRootPath && !expanded.has(parentPath)) {
        toggleDir(activeWorktreeId, parentPath)
      }
      setInlineInput({
        parentPath,
        type,
        depth,
        operationOwner: getFileExplorerOperationOwner(activeWorktreeId)
      })
    },
    [activeWorktreeId, displayRootPath, expanded, setInlineInput, toggleDir]
  )

  const startRename = useCallback(
    (node: TreeNode) =>
      setInlineInput({
        parentPath: dirname(node.path),
        type: 'rename',
        depth: getFileExplorerRowDepth(node),
        existingName: node.name,
        existingPath: node.path,
        isDirectory: node.isDirectory,
        operationOwner: node.operationOwner
      }),
    [setInlineInput]
  )

  const dismissInlineInput = useCallback(() => {
    setInlineInput(null)
    scheduleScrollFocus()
  }, [scheduleScrollFocus, setInlineInput])

  const handleInlineSubmit = useCallback(
    (value: string) => {
      if (!inlineInput || !value.trim() || !activeWorktreeId || !worktreePath) {
        setInlineInput(null)
        return
      }
      const name = value.trim()
      if (inlineInput.type === 'rename' && name === inlineInput.existingName) {
        setInlineInput(null)
        return
      }
      const run = async (): Promise<void> => {
        if (inlineInput.type === 'rename' && inlineInput.existingPath) {
          await renameFileOnDisk({
            confirmRefactor,
            oldPath: inlineInput.existingPath,
            newName: name,
            worktreeId: activeWorktreeId,
            worktreePath,
            operationOwner: inlineInput.operationOwner,
            refreshDir
          })
        } else {
          const fullPath = joinPath(inlineInput.parentPath, name)
          try {
            const operationGuard = captureFileExplorerOperationGuard(
              activeWorktreeId,
              inlineInput.operationOwner
            )
            const operationRoute = operationGuard.route
            const fileContext = {
              target: operationRoute.target,
              worktreeId: activeWorktreeId,
              worktreePath,
              connectionId: operationRoute.connectionId,
              expectedExecutionHostId: operationRoute.expectedExecutionHostId,
              expectedSshTargetId: operationRoute.expectedSshTargetId,
              expectedSshConnectionGeneration: operationRoute.expectedSshConnectionGeneration
            }
            const kind = inlineInput.type === 'folder' ? 'directory' : 'file'
            const currentContext = (): RuntimeFileOperationArgs => {
              const currentRoute = operationGuard.assertCurrent()
              return {
                ...fileContext,
                target: currentRoute.target,
                connectionId: currentRoute.connectionId
              }
            }
            operationGuard.assertCurrent()
            await createRuntimePath(fileContext, fullPath, kind)
            const parentForRefresh = inlineInput.parentPath
            commitFileExplorerOp({
              undo: async () => {
                const context = currentContext()
                const state = await createdPathState(context, fullPath, kind)
                operationGuard.assertCurrent()
                if (state === 'empty') {
                  await deleteRuntimePath(context, fullPath, kind === 'directory')
                }
                await refreshDir(parentForRefresh)
              },
              redo: async () => {
                await createRuntimePath(currentContext(), fullPath, kind)
                await refreshDir(parentForRefresh)
              }
            })
            await refreshDir(inlineInput.parentPath)
            if (inlineInput.type === 'file') {
              const runtimeEnvironmentId = runtimeTargetEnvironmentId(fileContext.target)
              openFile(
                {
                  filePath: fullPath,
                  relativePath: worktreePath ? fullPath.slice(worktreePath.length + 1) : name,
                  worktreeId: activeWorktreeId,
                  runtimeEnvironmentId: runtimeEnvironmentId ?? undefined,
                  language: detectLanguage(name),
                  mode: 'edit'
                },
                { suppressActiveRuntimeFallback: runtimeEnvironmentId === null }
              )
            }
          } catch (err) {
            await refreshDir(inlineInput.parentPath)
            toast.error(
              extractIpcErrorMessage(
                err,
                translate(
                  'components.toastFallbacks.fileCreateFailed',
                  "Failed to create '{{name}}'.",
                  { name }
                )
              )
            )
          }
        }
      }
      void run()
      setInlineInput(null)
      scheduleScrollFocus()
    },
    [
      inlineInput,
      setInlineInput,
      activeWorktreeId,
      worktreePath,
      refreshDir,
      openFile,
      scheduleScrollFocus,
      confirmRefactor
    ]
  )

  return {
    inlineInput,
    inlineInputIndex,
    startNew,
    startRename,
    dismissInlineInput,
    handleInlineSubmit
  }
}
