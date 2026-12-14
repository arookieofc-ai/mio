import type { Translate } from '@/i18n/use-translate'

export function diffCommentDraftTitle(
  t: Translate,
  lineNumber: number,
  startLine?: number
): string {
  return startLine && startLine !== lineNumber
    ? t(
        'auto.components.diff.comments.DiffCommentPopover.c845170b3b',
        'Lines {{value0}}-{{value1}}',
        { value0: startLine, value1: lineNumber }
      )
    : t('auto.components.diff.comments.DiffCommentPopover.e05063cfc1', 'Line {{value0}}', {
        value0: lineNumber
      })
}
