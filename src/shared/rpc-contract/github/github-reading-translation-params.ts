import { z } from 'zod'
import { GITHUB_READING_TRANSLATION_LIMITS as limits } from '../../github/reading-translation'
import { lazyZodObject } from '../../schema/lazy-zod-schema'

export const GitHubReadingTranslationParams = lazyZodObject(() => ({
  targetLanguage: z
    .string()
    .min(1)
    .max(limits.maxTargetLanguageChars)
    .regex(/^[a-z0-9-]+$/i)
    .refine((tag) => {
      try {
        Intl.getCanonicalLocales(tag)
        return true
      } catch {
        return false
      }
    }, 'Invalid target language tag'),
  providerKey: z.string().min(1).max(limits.maxProviderKeyChars),
  segments: z
    .array(
      z
        .string()
        .min(1)
        .max(limits.maxSegmentChars)
        .refine((segment) => Boolean(segment.trim()), 'Translation segments cannot be blank')
    )
    .min(1)
    .max(limits.maxSegments)
    .refine(
      (segments) =>
        segments.reduce((size, segment) => size + segment.length, 0) <= limits.maxTotalChars,
      'Translation batch is too long'
    )
}))
