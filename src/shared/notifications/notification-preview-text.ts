import { transformWithPlainSlackMentions } from '../connectors/slack-message-markup'
import { markdownPlainText } from '../markdown/markdown-plain-text'
import { sliceAtCodeUnitLimit } from '../text/surrogate-safe-text-slice'

export const NOTIFICATION_BODY_PREVIEW_MAX_LENGTH = 180
// Bound Markdown stripping on huge replies while leaving ample headroom before the 180-char cut.
const NOTIFICATION_MARKDOWN_SCAN_LIMIT = 4_096

export function markdownPreview(raw: string | null | undefined, slack = false): string {
  const trimmed = raw?.trim()
  if (!trimmed) {
    return ''
  }
  const bounded = sliceAtCodeUnitLimit(trimmed, NOTIFICATION_MARKDOWN_SCAN_LIMIT)
  const plain = slack
    ? transformWithPlainSlackMentions(bounded, markdownPlainText)
    : markdownPlainText(bounded)
  return normalizeNotificationText(plain, NOTIFICATION_BODY_PREVIEW_MAX_LENGTH)
}

export function normalizeNotificationText(
  value: string | null | undefined,
  maxLength: number
): string {
  const normalized = value?.replace(/\s+/g, ' ').trim() ?? ''
  return normalized.length <= maxLength
    ? normalized
    : `${sliceAtCodeUnitLimit(normalized, maxLength - 1)}…`
}
