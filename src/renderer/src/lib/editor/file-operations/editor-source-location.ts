import { isWorkspaceSelected } from '@/lib/workspace/ownership/active-workspace-host'
import { detectLanguage } from '../../../../../shared/editor-language/editor-language-detect'
import {
  normalizeRuntimePathForComparison,
  relativePathInsideRoot
} from '../../../../../shared/file-access/cross-platform-path'
import { toRuntimeExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { useAppStore } from '@/store'
import { scheduleEditorLineReveal } from '@/store/slices/editor/focus/editor-focus-reveal'
import { parseOpenIdeaLibraryPath } from '../../../../../shared/editor/openidea-library-path'
import { getRuntimeEnvironmentRevision } from '@/runtime/rpc/environment-revisions/runtime-environment-revision'
import {
  openEditorFilesOnHost,
  resolveEditorHost,
  type OpenIdeaEditorContext
} from './editor-language-host'

export type EditorSourceWorkspace = {
  worktreeId: string
  root: string
  target: RuntimeClientTarget
}
export function editorSourceWorkspace(
  ctx: OpenIdeaEditorContext
): EditorSourceWorkspace | undefined {
  const library = parseOpenIdeaLibraryPath(ctx.filePath)
  if (library && ctx.worktreeId) {
    const environmentId = ctx.source?.runtimeEnvironmentId
    if (
      environmentId
        ? library.pairingRevision === undefined ||
          getRuntimeEnvironmentRevision(environmentId) !== library.pairingRevision
        : library.pairingRevision !== undefined
    ) {
      return
    }
    const executionHostId = environmentId ? toRuntimeExecutionHostId(environmentId) : 'local'
    const root = useAppStore.getState().getKnownWorktreeById(ctx.worktreeId, executionHostId)?.path
    return root
      ? {
          worktreeId: ctx.worktreeId,
          root,
          target: environmentId ? { kind: 'environment', environmentId } : { kind: 'local' }
        }
      : undefined
  }
  const target = resolveEditorHost(ctx)
  return target && ctx.worktreeId && ctx.workspaceRoot
    ? { worktreeId: ctx.worktreeId, root: ctx.workspaceRoot, target }
    : undefined
}

export function isCurrentEditorSourceWorkspace(
  workspace: EditorSourceWorkspace,
  pairingRevision?: number
) {
  const { target } = workspace
  if (
    target.kind === 'environment' &&
    (pairingRevision === undefined ||
      getRuntimeEnvironmentRevision(target.environmentId) !== pairingRevision)
  ) {
    return false
  }
  const executionHost =
    target.kind === 'environment' ? toRuntimeExecutionHostId(target.environmentId) : 'local'
  const known = useAppStore.getState().getKnownWorktreeById(workspace.worktreeId, executionHost)
  return (
    known &&
    normalizeRuntimePathForComparison(known.path) ===
      normalizeRuntimePathForComparison(workspace.root)
  )
}

export async function openEditorSource(
  filePath: string,
  line: number,
  column: number,
  { worktreeId, root, target }: EditorSourceWorkspace
) {
  const library = parseOpenIdeaLibraryPath(filePath)
  const relativePath = library ? library.title : relativePathInsideRoot(root, filePath)
  if (!relativePath) {
    return
  }
  const state = useAppStore.getState()
  const environmentId = target.kind === 'environment' ? target.environmentId : null
  const executionHostId = environmentId ? toRuntimeExecutionHostId(environmentId) : 'local'
  if (library) {
    const currentRoot = state.getKnownWorktreeById(worktreeId, executionHostId)?.path
    if (
      !currentRoot ||
      normalizeRuntimePathForComparison(currentRoot) !== normalizeRuntimePathForComparison(root) ||
      (environmentId
        ? library.pairingRevision === undefined ||
          getRuntimeEnvironmentRevision(environmentId) !== library.pairingRevision
        : library.pairingRevision !== undefined)
    ) {
      return
    }
  }
  const pathKey = normalizeRuntimePathForComparison(filePath)
  const existing = openEditorFilesOnHost(target, root, worktreeId).find(
    (file) => normalizeRuntimePathForComparison(file.filePath) === pathKey
  )
  const editorPath = existing?.filePath ?? filePath
  const opened = state.openFile(
    {
      filePath: editorPath,
      relativePath: existing?.relativePath ?? relativePath,
      worktreeId,
      runtimeEnvironmentId: environmentId,
      language: detectLanguage(library?.title ?? filePath),
      ...(library ? { readOnly: true } : {}),
      mode: 'edit'
    },
    {
      executionHostId,
      focusEditor: true,
      suppressActiveRuntimeFallback: environmentId === null,
      requireSelectionForResult: true
    }
  )
  const id = typeof opened === 'string' ? opened : await opened
  const next = useAppStore.getState()
  const view = next.openFiles.find(
    (file) =>
      file.id === id &&
      file.worktreeId === worktreeId &&
      (file.runtimeEnvironmentId ?? null) === environmentId
  )
  if (!view) {
    return
  }
  if (!isWorkspaceSelected(next, { worktreeId, executionHostId })) {
    next.setActiveWorktree(worktreeId, executionHostId)
  }
  scheduleEditorLineReveal(useAppStore.getState, view.filePath, line, column, view.id)
}
