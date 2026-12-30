import {
  formatNativeChatFileReference,
  quoteNativeChatFileReference
} from '../../../../../shared/native-chat/input/composer/agent-image-paste'
import { nativeChatTextAttachmentParts } from '../../../../../shared/native-chat/attachments/native-chat-text-attachment-references'
import type { NativeChatComposerDraft } from './native-chat-composer-draft-storage'

export type NativeChatStagedInput = {
  text: string
  attachments?: readonly { path: string }[]
}

export type StagedFiles = {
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

export function currentFiles(files: StagedFiles): StagedFiles {
  return files.movedTo ? currentFiles(files.movedTo) : files
}

export function inputPaths(files: StagedFiles, input: NativeChatStagedInput): string[] {
  const referenced = new Set(
    nativeChatTextAttachmentParts(input.text, true, (path) => files.paths.has(path)).flatMap(
      (part) => (part.path ? [part.path] : [])
    )
  )
  return [...files.paths].filter(
    (path) => input.attachments?.some((image) => image.path === path) || referenced.has(path)
  )
}

export function rewriteUploadedStagedInput<T extends NativeChatStagedInput>(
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

export async function prepareNativeChatStagedInputUpload<T extends NativeChatStagedInput>(
  files: StagedFiles | undefined,
  input: T,
  session: { sessionId: string; runtimeEnvironmentId: string | null },
  localInput: (input: T) => T
): Promise<T> {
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
