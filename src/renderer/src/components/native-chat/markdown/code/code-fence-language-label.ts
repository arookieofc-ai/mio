import { bundledLanguagesInfo } from 'shiki/langs'
import { findCodeBlockLanguage } from '@/components/editor/rich-markdown/code-blocks/rich-markdown-code-block-languages'

/** Prefer picker labels, then highlighting names/aliases, then the original fence tag. */
export function getCodeFenceLanguageLabel(tag: string): string {
  const key = tag.trim().toLowerCase()
  const known = findCodeBlockLanguage(key)
  if (known) {
    return known.label ?? key
  }
  const info = bundledLanguagesInfo.find(
    (language) => language.id === key || language.aliases?.includes(key)
  )
  if (!info) {
    return tag
  }
  const canonical = findCodeBlockLanguage(info.id)
  return canonical ? (canonical.label ?? info.id) : info.name
}
