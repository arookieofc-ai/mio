import type { JSONContent } from '@tiptap/react'
import type { Translate } from '@/i18n/use-translate'
import type { NativeChatComposerImageAttachment } from '../../native-chat/attachments/chips/native-chat-image-attachment'
import {
  clearNativeChatComposerDraftIfUnchanged,
  readNativeChatComposerDraft
} from '../../native-chat/drafts/native-chat-composer-draft-store'
import {
  admitNativeChatPastedText,
  projectNativeChatPastedText
} from '../../native-chat/paste/native-chat-composer-pasted-text-references'
import { imageReferencesToPromptMarkers } from '../../../../../shared/native-chat/transcript/images/native-chat-sent-image-prompt-markers'
import type { BotItemCommentSkill } from '../../../../../shared/bots/bot-items'
import { botItemHeldAnswersLimitNotice } from './bot-item-held-answers'
import type { useBotItemQuestionSteps } from './use-bot-item-question-steps'

export function sendBotItemComment({
  scopeKey,
  draft,
  empty,
  pending,
  sendHeld,
  images,
  replyingTo,
  onSend,
  commentSkills,
  clearImageAttachments,
  setNotice,
  t
}: {
  scopeKey: string
  draft: string
  empty: boolean
  pending: boolean
  sendHeld: boolean
  images: readonly NativeChatComposerImageAttachment[]
  replyingTo: string | null
  onSend: ReturnType<typeof useBotItemQuestionSteps>['fromBox']
  commentSkills: (text: string, document: JSONContent | undefined) => BotItemCommentSkill[] | null
  clearImageAttachments: () => void
  setNotice: (text: string | null, errorText?: string) => void
  t: Translate
}): void {
  const submitted = readNativeChatComposerDraft(scopeKey)
  const cleared = !submitted.text.trim() && submitted.images.length === 0
  if (empty || pending || sendHeld || cleared) {
    return
  }
  if (!admitNativeChatPastedText(scopeKey, draft, setNotice)) {
    return
  }
  const sent = images.filter((image) => image.path)
  // Chips become the [Image #N] of the images sent, as chat numbers them.
  const text = imageReferencesToPromptMarkers(
    projectNativeChatPastedText(draft, submitted.pastedTextFiles),
    sent.map((image) => image.id)
  ).trim()
  const paths = sent.map((image) => image.path)
  const skills = commentSkills(text, submitted.document)
  if (!skills) {
    return
  }
  // Refused, the comment stays in the box, saying why.
  const limit = onSend(text, paths, replyingTo, skills)
  if (limit) {
    setNotice(botItemHeldAnswersLimitNotice(t, limit))
    return
  }
  if (clearNativeChatComposerDraftIfUnchanged(scopeKey, submitted)) {
    clearImageAttachments()
  }
  setNotice(null)
}
