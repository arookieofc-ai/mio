import type { Translate } from '../../../../i18n/mobile-i18n'

export function queuedImageCountLabel(t: Translate, count: number): string {
  return count === 1
    ? t('session.queuedMessageCardRow.images_one', '{{count}} image', { count })
    : t('session.queuedMessageCardRow.images_other', '{{count}} images', { count })
}
