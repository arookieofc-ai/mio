import { translate } from '@/i18n/i18n'
import {
  displayTextGenerationFailure,
  TEXT_GENERATION_FAILURE_COPY,
  type TextGenerationCopyValues,
  type TextGenerationDisplayFailure,
  type TextGenerationFailureCode
} from '../../../../shared/text-generation/text-generation-failure-copy'

export function textGenerationCopyText(
  code: TextGenerationFailureCode,
  values: TextGenerationCopyValues = {}
): string {
  return translate(
    `sourceControl.textGeneration.errors.${code}`,
    TEXT_GENERATION_FAILURE_COPY[code],
    values
  )
}

export function textGenerationErrorText(failure: TextGenerationDisplayFailure): string {
  return displayTextGenerationFailure(failure, textGenerationCopyText)
}

export function localizeTextGenerationResult<
  T extends { success: true } | ({ success: false } & TextGenerationDisplayFailure)
>(result: T): T {
  return result.success ? result : { ...result, error: textGenerationErrorText(result) }
}
