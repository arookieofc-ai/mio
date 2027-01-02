import type { SupportedUiLocale } from '../../../src/shared/i18n/ui-locale'
import { decodeLocaleCatalog, type LocaleCatalog } from './decode-locale-catalog'

export type { LocaleCatalog }

// Literal specifiers: Metro evaluates only the chosen module, and the page build splits each into its own chunk.
const CATALOG_IMPORTS: Record<Exclude<SupportedUiLocale, 'en'>, () => Promise<string>> = {
  de: () => import('./locales-compressed/de.generated').then((module) => module.default),
  es: () => import('./locales-compressed/es.generated').then((module) => module.default),
  fr: () => import('./locales-compressed/fr.generated').then((module) => module.default),
  ja: () => import('./locales-compressed/ja.generated').then((module) => module.default),
  ko: () => import('./locales-compressed/ko.generated').then((module) => module.default),
  pt: () => import('./locales-compressed/pt.generated').then((module) => module.default),
  ru: () => import('./locales-compressed/ru.generated').then((module) => module.default),
  tr: () => import('./locales-compressed/tr.generated').then((module) => module.default),
  zh: () => import('./locales-compressed/zh.generated').then((module) => module.default),
  'zh-Hant': () => import('./locales-compressed/zh-Hant.generated').then((module) => module.default)
}

export async function importBundledLocaleCatalog(
  locale: Exclude<SupportedUiLocale, 'en'>
): Promise<LocaleCatalog> {
  return decodeLocaleCatalog(await CATALOG_IMPORTS[locale](), locale)
}
