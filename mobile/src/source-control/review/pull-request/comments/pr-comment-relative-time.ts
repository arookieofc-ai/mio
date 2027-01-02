import { sourceControlRelativeAge } from '../../../../../../src/shared/source-control/review-comments/pr-comment-time'
import type { Translate } from '../../../../i18n/mobile-i18n'

export function commentRelativeTime(iso: string, now: number, t: Translate): string {
  const timestamp = Date.parse(iso)
  if (Number.isNaN(timestamp)) {
    return ''
  }
  const age = sourceControlRelativeAge(now - timestamp)
  if (!age) {
    return t('pullRequest.commentCard.justNow', 'just now')
  }
  const { count, unit } = age
  switch (unit) {
    case 'm':
      return count === 1
        ? t('pullRequest.commentCard.minutesAgo_one', '{{count}}m ago', { count })
        : t('pullRequest.commentCard.minutesAgo_other', '{{count}}m ago', { count })
    case 'h':
      return count === 1
        ? t('pullRequest.commentCard.hoursAgo_one', '{{count}}h ago', { count })
        : t('pullRequest.commentCard.hoursAgo_other', '{{count}}h ago', { count })
    case 'd':
      return count === 1
        ? t('pullRequest.commentCard.daysAgo_one', '{{count}}d ago', { count })
        : t('pullRequest.commentCard.daysAgo_other', '{{count}}d ago', { count })
    case 'mo':
      return count === 1
        ? t('pullRequest.commentCard.monthsAgo_one', '{{count}}mo ago', { count })
        : t('pullRequest.commentCard.monthsAgo_other', '{{count}}mo ago', { count })
    case 'y':
      return count === 1
        ? t('pullRequest.commentCard.yearsAgo_one', '{{count}}y ago', { count })
        : t('pullRequest.commentCard.yearsAgo_other', '{{count}}y ago', { count })
  }
}
