/* eslint-disable max-lines -- staged attachment ownership and editor history must share one lifecycle. */

import {
  formatNativeChatFileReference,
  quoteNativeChatFileReference
} from '../../../../../shared/native-chat/input/composer/agent-image-paste'
import { nativeChatTextAttachmentParts } from '../../../../../shared/native-chat/attachments/native-chat-text-attachment-references'
import type { NativeChatComposerDraft } from './native-chat-composer-draft-storage'
import {
  isBrowserAttachmentFileToken,
  releaseBrowserAttachmentFiles
} from '@/lib/files/drop/browser-attachment-files'
import { syncStagedScopePaths } from './native-chat-staged-scope'

export {
  isNativeChatStagedFileInScope,
  useIsNativeChatStagedFileInScope,
  useNativeChatStagedScopePaths
} from './native-chat-staged-scope'

export type NativeChatStagedInput = {
  text: string
  attachments?: readonly { path: string }[]
}

type StagedFiles = {
  paths: Set<string>
  draftPaths: Set<string>
  /** Files a draft edit removed, for the editor's undo to bring back. */
  removedPaths: Set<string>
  heldInputs: Set<Set<string>>
  leases: Set<Set<string>>
  draft?: NativeChatComposerDraft
  referenceText?: string
  textReferences: Set<string>
  movedTo?: StagedFiles
  uploads: Map<string, Map<string, Promise<string>>>
}
const staged = new Map<string, StagedFiles>()

function currentFiles(files: StagedFiles): StagedFiles {
  return files.movedTo ? currentFiles(files.movedTo) : files
}

function syncFilesScopes(files: StagedFiles): void {
  for (const [scope, held] of staged) {
    if (held === files || currentFiles(held) === files) {
      syncStagedScopePaths(scope, files.paths)
    }
  }
}

function inputPaths(files: StagedFiles, input: NativeChatStagedInput): string[] {
  const referenced = new Set(
    nativeChatTextAttachmentParts(input.text, true, (path) => files.paths.has(path)).flatMap(
      (part) => (part.path ? [part.path] : [])
    )
  )
  return [...files.paths].filter(
    (path) => input.attachments?.some((image) => image.path === path) || referenced.has(path)
  )
}

function rewriteUploadedStagedInput<T extends NativeChatStagedInput>(
  input: T,
  uploaded: Map<string, string>
): T {
  return {
    ...input,
    text: nativeChatTextAttachmentParts(input.text, true, (path) => uploaded.has(path))
      .map((part, index, parts) => {
        if (!part.path) {
          return part.text
        }
        const format = /^\S/.test(parts[index + 1]?.text ?? '')
          ? quoteNativeChatFileReference
          : formatNativeChatFileReference
        return format(uploaded.get(part.path)!)
      })
      .join(''),
    attachments: input.attachments?.map((image) => ({
      ...image,
      path: uploaded.get(image.path) ?? image.path
    }))
  }
}

export function hasNativeChatStagedFiles(scope: string): boolean {
  return (staged.get(scope)?.paths.size ?? 0) > 0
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
  draft: Pick<NativeChatComposerDraft, 'text' | 'pastedTextFiles'>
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
    ): Promise<T> => {
      if (!files || !session.runtimeEnvironmentId) {
        return localInput(input)
      }
      const paths = inputPaths(currentFiles(files), input)
      if (!paths.length) {
        return input
      }
      const { prepareNativeChatSessionAttachmentUpload, uploadNativeChatSessionAttachmentPaths } =
        await import('../attachments/uploads/native-chat-session-attachment-upload')
      const { resolveNativeChatRuntimeSessionAttachmentOwner } =
        await import('../attachments/uploads/native-chat-attachment-owner')
      const owner = resolveNativeChatRuntimeSessionAttachmentOwner({
        sessionId: session.sessionId,
        runtimeEnvironmentId: session.runtimeEnvironmentId
      })
      if (owner.kind !== 'runtime-session') {
        throw new Error('The chat attachment host is unavailable.')
      }
      const prepared = await prepareNativeChatSessionAttachmentUpload(owner)
      if (!prepared.ok) {
        throw new Error(prepared.notice)
      }
      const ownerFiles = currentFiles(files)
      const key = JSON.stringify(prepared.target)
      const uploads = ownerFiles.uploads.get(key) ?? new Map<string, Promise<string>>()
      ownerFiles.uploads.set(key, uploads)
      const missing = paths.filter((path) => !uploads.has(path))
      if (missing.length) {
        const upload = uploadNativeChatSessionAttachmentPaths(missing, prepared.target)
        for (const source of missing) {
          const saved = upload.then((result) => {
            const uploaded = result.uploaded.find((file) => file.sourcePath === source)
            if (uploaded) {
              return uploaded.path
            }
            throw new Error(
              result.failed.find((file) => file.sourcePath === source)?.reason ||
                'Some attachments could not be uploaded.'
            )
          })
          uploads.set(source, saved)
          void saved.catch(() => {
            const currentUploads = currentFiles(files).uploads.get(key)
            if (currentUploads?.get(source) === saved) {
              currentUploads.delete(source)
            }
          })
        }
      }
      const uploaded = new Map(
        await Promise.all(paths.map(async (path) => [path, await uploads.get(path)!] as const))
      )
      return rewriteUploadedStagedInput(input, uploaded)
    }
  }
}
