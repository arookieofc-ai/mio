import type { ExecutionHostId } from '../../../../src/shared/execution-host/execution-host'
import { workspaceRouteParams } from '../../navigation/workspace-execution-host'
import {
  isChatAttachmentStorePath,
  isCommittedChatAttachmentCandidate
} from '../../../../src/shared/native-chat/attachments/native-chat-text-attachment-references'
import {
  navigateToMobileFilePreview,
  type MobileFilePreviewRouter
} from '../../files/preview/mobile-file-preview-navigation'
import type { useMobileTranslation } from '../../i18n/use-mobile-translation'
import {
  normalizeFilePath,
  splitFilePathLineSuffix
} from '../../components/markdown/links/markdown-file-path-detection'
import { displayNameFromPreviewPath } from '../../files/preview/mobile-file-preview-route'
import { isWindowsAbsolutePathLike } from '../../../../src/shared/file-access/cross-platform-path'

export type OpenBotItemFileOptions = { attachment?: boolean }
export type BotItemFileOpener = (path: string, options?: OpenBotItemFileOptions) => void
export type BotPanelOpenFile = (
  path: string,
  toast: (message: string) => void,
  current: () => boolean,
  options?: OpenBotItemFileOptions
) => void

/** Opens a file an item links or a comment attaches, from the bot's home (`worktreeId`); a path
 *  outside the bot's folder, or an attachment with no phone preview, is refused with a toast. */
export function openBotItemFile(input: {
  path: string
  router: MobileFilePreviewRouter
  hostId: string
  worktreeId: string
  t: ReturnType<typeof useMobileTranslation>
  toast: (message: string) => void
  /** Closes the bot's sheet once the preview is up. */
  onRequestClose?: () => void
  current?: () => boolean
  executionHost?: ExecutionHostId
  attachment?: boolean
}): void {
  const { path, router, hostId, worktreeId, t, toast, onRequestClose } = input
  // A comment's text file opens from the bot host's attachment store, as in chat.
  if (input.current && !input.current()) {
    return
  }
  const route = workspaceRouteParams(input.executionHost)
  if (input.attachment && isCommittedChatAttachmentCandidate(path)) {
    navigateToMobileFilePreview(
      router,
      { hostId, worktreeId, ...route, source: 'chatAttachment', absolutePath: path },
      { embedded: true, onRequestClose }
    )
    return
  }
  // Other attachment files (a PDF, say) have no phone preview.
  if (isChatAttachmentStorePath(path)) {
    const name = path.split(/[\\/]/).at(-1) ?? path
    toast(t('bots.items.comment.fileOnComputer', 'Open {{name}} on your computer.', { name }))
    return
  }
  // `notes.md:12` opens notes.md at line 12.
  const { path: filePath, line, column } = splitFilePathLineSuffix(path)
  // Only a file in the bot's folder opens, as on the desktop.
  if (!isBotFolderPath(filePath)) {
    toast(t('bots.items.link.fileOutside', "{{path}} isn't in this bot's folder", { path }))
    return
  }
  navigateToMobileFilePreview(
    router,
    {
      hostId,
      worktreeId,
      ...route,
      relativePath: normalizeFilePath(filePath),
      name: displayNameFromPreviewPath(filePath),
      ...(line !== null ? { line: String(line) } : {}),
      ...(column !== null ? { column: String(column) } : {})
    },
    { embedded: true, onRequestClose }
  )
}

/** A link to a file in the bot's folder: relative (no root, drive or UNC), never climbing out of it. */
function isBotFolderPath(path: string): boolean {
  return (
    !/^[\\/~]/.test(path) && !isWindowsAbsolutePathLike(path) && !path.split(/[\\/]/).includes('..')
  )
}
