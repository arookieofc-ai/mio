import { StyleSheet } from 'react-native'
import { chatReadingSize } from '../../../../theme/chat-reading-size'
import { feedback, radii, spacing, type, typography } from '../../../../theme/mobile-theme'
import { themedStyleSheet } from '../../../../theme/themed-styles'

export const CHAT_PROSE_SCALE = 1.25

/** Pinch-zoomed type keeps its leading, so zoomed lines never overlap. */
export function scaledType(size: number, fontScale: number, leading = 6) {
  return { fontSize: size * fontScale, lineHeight: (size + leading) * fontScale }
}
export const MONO_SIZE = 12

function scaledRole({ fontSize, lineHeight }: { fontSize: number; lineHeight: number }) {
  return (fontScale: number) => scaledType(fontSize, fontScale, lineHeight - fontSize)
}
/** A status row's words: updates, mail, tools, thinking and the working line. */
export function chatRowType(fontScale: number) {
  const { row, rowLeading } = chatReadingSize()
  return scaledType(row, fontScale, rowLeading - row)
}
/** Times and captions beside those words. */
export const chatMetaType = scaledRole(type.chatMeta)

export const stylesSheet = themedStyleSheet((colors) => ({
  row: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm
  },
  rowUser: {
    alignItems: 'flex-end'
  },
  content: {
    maxWidth: '100%',
    gap: spacing.sm
  },
  // The fill alone sets it apart; a one-line message reads as a pill.
  userBubble: {
    maxWidth: '85%',
    backgroundColor: colors.chatUserSurface,
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 10
  },
  hostNotice: {
    color: colors.textMuted
  },
  reasoning: {
    opacity: 0.7,
    // Starts under the headline, past the 15 pt brain and its gap.
    paddingLeft: 15 + spacing.sm
  },
  reasoningToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    // With the toggle's 6 pt hitSlop above and below, a 44 pt touch target.
    minHeight: 32
  },
  reasoningPressed: {
    opacity: feedback.pressedOpacity
  },
  reasoningHeadline: {
    color: colors.textMuted,
    fontSize: typography.bodySize,
    flexShrink: 1
  },
  reasoningCaretOpen: {
    transform: [{ rotate: '90deg' }]
  },
  reasoningBody: {
    maxHeight: 240
  },
  agentMessage: {
    paddingLeft: spacing.md,
    borderLeftWidth: 2,
    borderLeftColor: colors.borderSubtle
  },
  agentAttribution: {
    color: colors.textMuted,
    fontSize: typography.metaSize
  },
  // Same gap as the tool rows' icon and sentence, between the time and its actions.
  meta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6
  },
  // 24 pt from a reply's last line to its copy and ⋯ glyphs, which sit 4 pt into their 24 pt boxes.
  metaReply: {
    marginTop: spacing.lg + spacing.xs
  },
  // 32 pt boxes 12 apart so their 44 pt targets meet without overlapping; -8 pt ends Copy's 16 pt glyph on the bubble's edge.
  metaActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    marginRight: -spacing.sm
  },
  unsentNotice: {
    maxWidth: '88%',
    marginTop: spacing.xs,
    color: colors.statusRed,
    fontSize: typography.metaSize
  },
  automationResultsCarried: {
    marginTop: spacing.xs,
    color: colors.textMuted,
    fontSize: typography.metaSize
  },
  showFull: {
    alignSelf: 'flex-start',
    paddingTop: spacing.xs
  },
  showFullText: {
    color: colors.textMuted,
    fontSize: typography.metaSize,
    fontWeight: '600'
  },
  imageRef: {
    color: colors.textSecondary,
    fontSize: chatReadingSize().body
  },
  imageThumb: {
    width: 200,
    height: 150,
    borderRadius: radii.surface,
    backgroundColor: colors.bgRaised,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderSubtle
  }
}))
