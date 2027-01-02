import { sourceControlRelativeAge } from '../../../../src/shared/source-control/review-comments/pr-comment-time'
import type { Translate } from '../../i18n/mobile-i18n'

export function formatCommitTime(
  timestampMs: number | null | undefined,
  nowMs: number,
  t: Translate
): string {
  // Epoch zero is valid; test nullishness instead of truthiness.
  if (timestampMs == null) {
    return ''
  }
  const age = sourceControlRelativeAge(nowMs - timestampMs)
  if (!age) {
    return t('sourceControl.gitHistory.justNow', 'just now')
  }
  const { count, unit } = age
  switch (unit) {
    case 'm':
      return count === 1
        ? t('sourceControl.gitHistory.minutes_one', '{{count}}m', { count })
        : t('sourceControl.gitHistory.minutes_other', '{{count}}m', { count })
    case 'h':
      return count === 1
        ? t('sourceControl.gitHistory.hours_one', '{{count}}h', { count })
        : t('sourceControl.gitHistory.hours_other', '{{count}}h', { count })
    case 'd':
      return count === 1
        ? t('sourceControl.gitHistory.days_one', '{{count}}d', { count })
        : t('sourceControl.gitHistory.days_other', '{{count}}d', { count })
    case 'mo':
      return count === 1
        ? t('sourceControl.gitHistory.months_one', '{{count}}mo', { count })
        : t('sourceControl.gitHistory.months_other', '{{count}}mo', { count })
    case 'y':
      return count === 1
        ? t('sourceControl.gitHistory.years_one', '{{count}}y', { count })
        : t('sourceControl.gitHistory.years_other', '{{count}}y', { count })
  }
}
