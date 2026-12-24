import type { Text } from '@codemirror/state'
import type { OpenIdeaRenameFile } from '../../../../../shared/rpc-contract/editor/openidea-document'
import { toLf } from '../../../../../shared/editor/saving/editor-end-of-line'
import { stripByteOrderMark } from '../../../../../shared/text/byte-order-mark'
import {
  normalizeRuntimePathForComparison,
  resolveRuntimePath
} from '../../../../../shared/file-access/cross-platform-path'
import { openEditorFilesOnHost } from '@/lib/editor/file-operations/editor-language-host'
import type { EditorSourceWorkspace } from '@/lib/editor/file-operations/editor-source-location'
import { useAppStore } from '@/store'
import type { OpenIdeaEditorDocument } from './openidea-editor-document'
import type { OpenIdeaRoute } from './openidea-editor-route'
import { sendOpenIdeaDocument as send } from './openidea-document-rpc'

export type EditorEditTarget = NonNullable<
  Awaited<ReturnType<OpenIdeaEditorDocument['editTarget']>>
>
type Draft = { relativePath: string; text: string }
export const changed = 'A workspace draft changed. Refresh the edit preview.'

export function captureDrafts(workspace: EditorSourceWorkspace, paths?: ReadonlySet<string>) {
  const state = useAppStore.getState()
  const drafts = new Map<string, Draft>()
  for (const file of openEditorFilesOnHost(
    workspace.target,
    workspace.root,
    workspace.worktreeId
  )) {
    const key = normalizeRuntimePathForComparison(file.filePath)
    if (paths && !paths.has(key)) {
      continue
    }
    const text = state.editorDrafts[file.id]
    if (text === undefined && !file.isDirty) {
      continue
    }
    if (text === undefined || (drafts.has(key) && drafts.get(key)?.text !== text)) {
      throw new Error('Resolve the divergent workspace drafts before applying edits.')
    }
    drafts.set(key, { relativePath: file.relativePath, text })
  }
  return drafts
}

export function assertDraftsCurrent(
  workspace: EditorSourceWorkspace,
  expected: Map<string, Draft>,
  paths?: ReadonlySet<string>
) {
  const current = captureDrafts(workspace, paths)
  if (
    current.size !== expected.size ||
    Array.from(current).some(([key, draft]) => expected.get(key)?.text !== draft.text)
  ) {
    throw new Error(changed)
  }
}

export function updateOpenFiles(
  workspace: EditorSourceWorkspace,
  changes: Map<string, OpenIdeaRenameFile>,
  drafts: Map<string, Draft>,
  updated: Map<string, string>
): void {
  const state = useAppStore.getState()
  const reload = new Set<string>()
  for (const file of openEditorFilesOnHost(
    workspace.target,
    workspace.root,
    workspace.worktreeId
  )) {
    const key = normalizeRuntimePathForComparison(file.filePath)
    if (!changes.has(key)) {
      continue
    }
    const current = state.editorDrafts[file.id]
    const after = updated.get(key)
    if (current === undefined && !file.isDirty) {
      reload.add(file.id)
    } else if (current !== undefined && current === drafts.get(key)?.text && after !== undefined) {
      state.setEditorDraft(file.id, after)
    } else {
      state.setExternalMutation(file.id, 'changed')
    }
  }
  if (reload.size) {
    useAppStore.setState((s) => ({
      openFiles: s.openFiles.map((f) =>
        reload.has(f.id) && !f.isDirty
          ? {
              ...f,
              fileContentReloadNonce: (f.fileContentReloadNonce ?? 0) + 1
            }
          : f
      )
    }))
  }
}

export async function pinWorkspaceDrafts(
  target: EditorEditTarget,
  workspace: EditorSourceWorkspace,
  source: Text
) {
  const drafts = captureDrafts(workspace)
  const pins: { route: OpenIdeaRoute; handle: string; key: string }[] = []
  const release = () => {
    target.renewal.updatePins(
      pins.map((pin) => pin.handle),
      false
    )
    for (const { route, handle } of pins.splice(0)) {
      void send(route, { kind: 'close', handle }).catch(() => {})
    }
  }
  try {
    const sourcePin = await send(target.route, { kind: 'open', text: source.toString() })
    if (sourcePin.kind !== 'opened' || sourcePin.version !== target.version) {
      if (sourcePin.kind === 'opened') {
        void send(target.route, { kind: 'close', handle: sourcePin.handle }).catch(() => {})
      }
      throw new Error(changed)
    }
    const sourceKey = normalizeRuntimePathForComparison(
      resolveRuntimePath(workspace.root, target.route.relativePath)
    )
    pins.push({ route: target.route, handle: sourcePin.handle, key: sourceKey })
    for (const [key, draft] of drafts) {
      const text = toLf(stripByteOrderMark(draft.text))
      if (key === sourceKey) {
        if (text !== source.toString()) {
          throw new Error(changed)
        }
        continue
      }
      const route = { ...target.route, relativePath: draft.relativePath }
      const opened = await send(route, { kind: 'open', text })
      if (opened.kind !== 'opened') {
        throw new Error(changed)
      }
      pins.push({ route, handle: opened.handle, key })
    }
    if (!target.isCurrent()) {
      throw new Error(changed)
    }
    const { version, route } = target
    const { handle } = sourcePin
    assertDraftsCurrent(workspace, drafts)
    target.renewal.updatePins(
      pins.map((pin) => pin.handle),
      true
    )
    return { pins, drafts, handle, route, version, workspace, target, release }
  } catch (error) {
    release()
    throw error
  }
}
export type PinnedWorkspaceDrafts = Awaited<ReturnType<typeof pinWorkspaceDrafts>>
