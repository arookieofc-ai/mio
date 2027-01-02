import { useMobileTranslation } from '../i18n/use-mobile-translation'
import type { BotTemplateCategory } from '../../../src/shared/bots/bot-templates'
import { botTemplateCategoryLabel } from '../../../src/shared/bots/bot-template-text'

/** A template category's name, as the desktop page says it. */
export function useBotTemplateCategoryLabel(): (category: BotTemplateCategory) => string {
  const t = useMobileTranslation()
  return (category) => botTemplateCategoryLabel(category, t)
}
