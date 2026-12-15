// A comment's files as file links, styled as chat's: their names in one wrapping line. A click goes
// through the item view's link handler, so it gets the regular file-link popover and ⌘ / ⇧⌘ clicks.
import { useContext } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { createNativeChatFileHref } from '../../../../../shared/native-chat/file-access/native-chat-href-routing'
import {
  chatTextAttachmentName,
  isCommittedChatAttachmentCandidate
} from '../../../../../shared/native-chat/attachments/native-chat-text-attachment-references'
import { useNativeChatLinkClick } from '../../native-chat/links/actions/native-chat-link-click-context'
import { NativeChatTextAttachmentOpener } from '../../native-chat/media/text/NativeChatTextAttachments'
import { TextTooltip } from '@/components/ui/tooltip'
import { isNativeChatStagedFileInScope } from '../../native-chat/drafts/native-chat-draft-attachment-staging'
import { isBrowserAttachmentFileToken } from '@/lib/files/drop/browser-attachment-files'

export function BotItemCommentFiles({
  paths,
  stagedScope
}: {
  paths: readonly string[]
  stagedScope?: string | null
}): React.JSX.Element | null {
  const t = useTranslate()
  const onLinkClick = useNativeChatLinkClick()
  // Where links don't open, a text file still opens chat's preview.
  const openText = useContext(NativeChatTextAttachmentOpener)
  if (paths.length === 0) {
    return null
  }
  return (
    <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[13px]">
      {paths.map((path) => {
        const name = chatTextAttachmentName(
          path,
          t('components.native-chat.composer.pastedTextLabel', 'Pasted text')
        )
        const staged = Boolean(stagedScope && isNativeChatStagedFileInScope(stagedScope, path))
        const previewOnly = staged || isBrowserAttachmentFileToken(path)
        const preview =
          openText && (previewOnly || isCommittedChatAttachmentCandidate(path))
            ? () => openText(path)
            : null
        const href = createNativeChatFileHref(path, 'literal')
        return (
          <TextTooltip key={path} text={name}>
            <a
              href={href}
              className="min-w-0 max-w-full truncate text-primary underline underline-offset-2 hover:text-primary/80"
              onClick={(event) => {
                event.preventDefault()
                if (previewOnly) {
                  preview?.()
                } else if (onLinkClick) {
                  onLinkClick(event, href)
                } else {
                  preview?.()
                }
              }}
            >
              {name}
            </a>
          </TextTooltip>
        )
      })}
    </div>
  )
}
