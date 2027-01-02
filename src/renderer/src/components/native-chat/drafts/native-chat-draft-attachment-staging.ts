import {
  isBrowserAttachmentFileToken,
  releaseBrowserAttachmentFiles
} from '@/lib/files/drop/browser-attachment-files'
import { nativeChatTextAttachmentParts } from '../../../../../shared/native-chat/attachments/native-chat-text-attachment-references'
import type { NativeChatComposerDraft } from './native-chat-composer-draft-storage'
import { syncStagedScopePaths } from './native-chat-staged-scope'
import {
  currentFiles,
  inputPaths,
  prepareNativeChatStagedInputUpload,
  rewriteUploadedStagedInput,
  type NativeChatStagedInput,
  type StagedFiles
} from './native-chat-staged-input-upload'

export type { NativeChatStagedInput } from './native-chat-staged-input-upload'

export {
  isNativeChatStagedFileInScope,
  useIsNativeChatStagedFileInScope,
  useNativeChatStagedScopePaths
} from './native-chat-staged-scope'
const staged = new Map<string, StagedFiles>()

function syncFilesScopes(files: StagedFiles): void {
  for (const [scope, held] of staged) {
    if (held === files || currentFiles(held) === files) {
      syncStagedScopePaths(scope, files.paths)
    }
  }
}

export function hasNativeChatStagedFiles(scope: string): boolean {
  return (staged.get(scope)?.paths.size ?? 0) > 0
}

export function getNativeChatStagedFilePaths(scope: string): string[] {
  return [...(staged.get(scope)?.paths ?? [])]
}

export function stageNativeChatDraftFile(scope: string, path: string): void {
  let files = staged.get(scope)
  if (!files) {
    files = {
      paths: new Set(),
      draftPaths: new Set(),
      removedPaths: new Set(),
      heldInputs: new Set(),
      leases: new Set(),
      textReferences: new Set(),
      uploads: new Map()
    }
    staged.set(scope, files)
  }
  files.paths.add(path)
  files.draftPaths.add(path)
  syncFilesScopes(files)
}

export function moveNativeChatStagedFiles(from: string, to: string): void {
  if (from === to) {
    return
  }
  const files = staged.get(from)
  if (!files) {
    return
  }
  const existing = staged.get(to)
  if (existing) {
    existing.paths.forEach((path) => files.paths.add(path))
    existing.draftPaths.forEach((path) => files.draftPaths.add(path))
    existing.leases.forEach((lease) => files.leases.add(lease))
    existing.heldInputs.forEach((held) => files.heldInputs.add(held))
    for (const [target, uploads] of existing.uploads) {
      const held = files.uploads.get(target) ?? new Map<string, Promise<string>>()
      uploads.forEach((upload, path) => held.set(path, held.get(path) ?? upload))
      files.uploads.set(target, held)
    }
    existing.movedTo = files
  }
  staged.set(to, files)
  staged.delete(from)
  syncStagedScopePaths(from)
  syncFilesScopes(files)
  files.draft = undefined
}

function pruneFiles(files: StagedFiles, removedByEdit = false): void {
  const retained = new Set([
    ...files.draftPaths,
    ...[...files.heldInputs].flatMap((held) => [...held]),
    ...[...files.leases].flatMap((lease) => [...lease])
  ])
  const released = [...files.paths].filter((path) => !retained.has(path))
  if (removedByEdit) {
    released.forEach((path) => {
      if (!isBrowserAttachmentFileToken(path)) {
        files.removedPaths.add(path)
      }
    })
  }
  releaseFiles(files, released)
}

/** Draft edits release removed files; accepted sends keep their own leases until settlement. */
export function reconcileNativeChatStagedDraft(
  scope: string,
  draft?: NativeChatComposerDraft
): void {
  const files = staged.get(scope)
  if (!files || files.draft === draft) {
    return
  }
  const previous = files.draft
  files.draft = draft
  if (
    previous &&
    draft &&
    previous.text === draft.text &&
    previous.images === draft.images &&
    previous.pastedTextFiles === draft.pastedTextFiles
  ) {
    return
  }
  if (files.referenceText !== draft?.text) {
    files.referenceText = draft?.text
    files.textReferences = new Set(
      nativeChatTextAttachmentParts(draft?.text ?? '', true, () => true).flatMap((part) =>
        part.path ? [part.path] : []
      )
    )
  }
  const images = new Set(draft?.images.map(({ path }) => path))
  const pasted = new Set(Object.values(draft?.pastedTextFiles ?? {}))
  files.draftPaths = new Set(
    [...files.paths].filter((path) => {
      if (images.has(path) || pasted.has(path)) {
        return true
      }
      return files.textReferences.has(path)
    })
  )
  files.textReferences.forEach((path) => files.removedPaths.delete(path))
  pruneFiles(files, true)
}

/** Track files whose references the editor's undo or redo brought back. */
export function restoreUndoneNativeChatStagedFiles(
  scope: string,
  draft: Pick<NativeChatComposerDraft, 'text'> &
    Partial<Pick<NativeChatComposerDraft, 'pastedTextFiles'>>
): void {
  const removed = staged.get(scope)?.removedPaths
  if (!removed?.size) {
    return
  }
  const pasted = Object.values(draft.pastedTextFiles ?? {})
  const references = nativeChatTextAttachmentParts(draft.text, true, (path) =>
    removed.has(path)
  ).flatMap(({ path }) => (path ? [path] : []))
  for (const path of [...pasted, ...references]) {
    if (path && removed.delete(path)) {
      stageNativeChatDraftFile(scope, path)
    }
  }
}

export function forgetRemovedNativeChatStagedFiles(scope: string): void {
  staged.get(scope)?.removedPaths.clear()
}

/** `keepEarlier` adds a held message behind the ones already held, instead of replacing them. */
export function holdNativeChatStagedInput(
  scope: string,
  input: NativeChatStagedInput,
  options: { keepEarlier?: true } = {}
): void {
  const files = staged.get(scope)
  if (files) {
    if (!options.keepEarlier) {
      files.heldInputs.clear()
    }
    files.heldInputs.add(new Set(inputPaths(files, input)))
    pruneFiles(files)
  }
}

function releaseFiles(files: StagedFiles, paths: string[]): void {
  releaseBrowserAttachmentFiles(paths)
  for (const path of paths) {
    files.paths.delete(path)
    files.draftPaths.delete(path)
    files.textReferences.delete(path)
    files.uploads.forEach((uploads) => uploads.delete(path))
  }
  if (!files.paths.size && !files.removedPaths.size) {
    for (const [scope, held] of staged) {
      if (held === files || currentFiles(held) === files) {
        staged.delete(scope)
        syncStagedScopePaths(scope)
      }
    }
  }
  syncFilesScopes(files)
}

export function releaseNativeChatStagedFiles(scope: string): void {
  const files = staged.get(scope)
  if (files) {
    files.removedPaths.clear()
    releaseFiles(files, [...files.paths])
    staged.delete(scope)
  }
}

/** Keep the submitted files across draft moves, and retain successful uploads after a partial failure. */
export function captureNativeChatStagedInput(scope: string, input?: NativeChatStagedInput) {
  const files = staged.get(scope)
  const paths = files ? (input ? inputPaths(files, input) : [...files.paths]) : []
  const matching = [...(files?.heldInputs ?? [])].filter(
    (held) => paths.length === held.size && paths.every((path) => held.has(path))
  )
  // Two held messages naming the same files each take their own set; a retry re-adopts its leased one.
  const lease = matching.find((held) => !files?.leases.has(held)) ?? matching[0] ?? new Set(paths)
  files?.leases.add(lease)
  /** For an agent on this machine, which reads the files where they are. */
  const localInput = <T extends NativeChatStagedInput>(input: T): T =>
    paths.length ? rewriteUploadedStagedInput(input, new Map(paths.map((p) => [p, p]))) : input
  return {
    localInput,
    release: (input?: NativeChatStagedInput): void => {
      if (files) {
        const owner = currentFiles(files)
        const released = input ? inputPaths(owner, input) : [...lease]
        released.forEach((path) => lease.delete(path))
        if (!lease.size) {
          owner.leases.delete(lease)
          owner.heldInputs.delete(lease)
        }
        pruneFiles(owner)
      }
    },
    prepare: async <T extends NativeChatStagedInput>(
      input: T,
      session: { sessionId: string; runtimeEnvironmentId: string | null }
    ): Promise<T> => prepareNativeChatStagedInputUpload(files, input, session, localInput)
  }
}
