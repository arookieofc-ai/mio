import {
  currentNativeChatStagedFiles,
  nativeChatStagedFiles,
  nativeChatStagedInputPaths,
  pruneNativeChatStagedFiles,
  rewriteNativeChatStagedInput,
  type NativeChatStagedInput
} from './native-chat-staged-file-state'

/** Keep submitted files across draft moves and retain successful uploads after partial failure. */
export function captureNativeChatStagedInput(scope: string, input?: NativeChatStagedInput) {
  const files = nativeChatStagedFiles.get(scope)
  const paths = files ? (input ? nativeChatStagedInputPaths(files, input) : [...files.paths]) : []
  const matching = [...(files?.heldInputs ?? [])].filter(
    (held) => paths.length === held.size && paths.every((path) => held.has(path))
  )
  // Two held messages naming the same files each take their own set; a retry re-adopts its leased one.
  const lease = matching.find((held) => !files?.leases.has(held)) ?? matching[0] ?? new Set(paths)
  files?.leases.add(lease)
  /** For an agent on this machine, which reads the files where they are. */
  const localInput = <T extends NativeChatStagedInput>(input: T): T =>
    paths.length
      ? rewriteNativeChatStagedInput(input, new Map(paths.map((path) => [path, path])))
      : input
  return {
    localInput,
    release: (input?: NativeChatStagedInput): void => {
      if (files) {
        const owner = currentNativeChatStagedFiles(files)
        const released = input ? nativeChatStagedInputPaths(owner, input) : [...lease]
        released.forEach((path) => lease.delete(path))
        if (!lease.size) {
          owner.leases.delete(lease)
          owner.heldInputs.delete(lease)
        }
        pruneNativeChatStagedFiles(owner)
      }
    },
    prepare: async <T extends NativeChatStagedInput>(
      input: T,
      session: { sessionId: string; runtimeEnvironmentId: string | null }
    ): Promise<T> => {
      if (!files || !session.runtimeEnvironmentId) {
        return localInput(input)
      }
      const paths = nativeChatStagedInputPaths(currentNativeChatStagedFiles(files), input)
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
      const ownerFiles = currentNativeChatStagedFiles(files)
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
            const currentUploads = currentNativeChatStagedFiles(files).uploads.get(key)
            if (currentUploads?.get(source) === saved) {
              currentUploads.delete(source)
            }
          })
        }
      }
      const uploaded = new Map(
        await Promise.all(paths.map(async (path) => [path, await uploads.get(path)!] as const))
      )
      return rewriteNativeChatStagedInput(input, uploaded)
    }
  }
}
