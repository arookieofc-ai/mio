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

export type NativeChatStagedInput = {
  text: string
  attachments?: readonly { path: string }[]
}

export type NativeChatStagedFiles = {
  paths: Set<string>
  draftPaths: Set<string>
  /** Files a draft edit removed, for the editor's undo to bring back. */
  removedPaths: Set<string>
  heldInputs: Set<Set<string>>
  leases: Set<Set<string>>
  draft?: NativeChatComposerDraft
  referenceText?: string
  textReferences: Set<string>
  movedTo?: NativeChatStagedFiles
  uploads: Map<string, Map<string, Promise<string>>>
}

export const nativeChatStagedFiles = new Map<string, NativeChatStagedFiles>()

export function createNativeChatStagedFiles(): NativeChatStagedFiles {
  return {
    paths: new Set(),
    draftPaths: new Set(),
    removedPaths: new Set(),
    heldInputs: new Set(),
    leases: new Set(),
    textReferences: new Set(),
    uploads: new Map()
  }
}

export function currentNativeChatStagedFiles(files: NativeChatStagedFiles): NativeChatStagedFiles {
  return files.movedTo ? currentNativeChatStagedFiles(files.movedTo) : files
}

export function syncNativeChatStagedFileScopes(files: NativeChatStagedFiles): void {
  for (const [scope, held] of nativeChatStagedFiles) {
    if (held === files || currentNativeChatStagedFiles(held) === files) {
      syncStagedScopePaths(scope, files.paths)
    }
  }
}

export function nativeChatStagedInputPaths(
  files: NativeChatStagedFiles,
  input: NativeChatStagedInput
): string[] {
  const referenced = new Set(
    nativeChatTextAttachmentParts(input.text, true, (path) => files.paths.has(path)).flatMap(
      (part) => (part.path ? [part.path] : [])
    )
  )
  return [...files.paths].filter(
    (path) => input.attachments?.some((image) => image.path === path) || referenced.has(path)
  )
}

export function rewriteNativeChatStagedInput<T extends NativeChatStagedInput>(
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

export function pruneNativeChatStagedFiles(
  files: NativeChatStagedFiles,
  removedByEdit = false
): void {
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
  releaseNativeChatStagedFilePaths(files, released)
}

export function releaseNativeChatStagedFilePaths(
  files: NativeChatStagedFiles,
  paths: string[]
): void {
  releaseBrowserAttachmentFiles(paths)
  for (const path of paths) {
    files.paths.delete(path)
    files.draftPaths.delete(path)
    files.textReferences.delete(path)
    files.uploads.forEach((uploads) => uploads.delete(path))
  }
  if (!files.paths.size && !files.removedPaths.size) {
    for (const [scope, held] of nativeChatStagedFiles) {
      if (held === files || currentNativeChatStagedFiles(held) === files) {
        nativeChatStagedFiles.delete(scope)
        syncStagedScopePaths(scope)
      }
    }
  }
  syncNativeChatStagedFileScopes(files)
}
