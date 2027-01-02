import {
  displayTextGenerationFailure,
  TEXT_GENERATION_FAILURE_COPY as EN,
  type TextGenerationCopyValues,
  type TextGenerationDisplayFailure,
  type TextGenerationFailureCode
} from '../../../../src/shared/text-generation/text-generation-failure-copy'
import { translate } from '../../i18n/mobile-i18n'

function renderFailure(code: TextGenerationFailureCode, values: TextGenerationCopyValues): string {
  return translate(`sourceControl.textGenerationFailure.${code}`, EN[code], values)
}

export function textGenerationErrorText(failure: TextGenerationDisplayFailure): string {
  return displayTextGenerationFailure(failure, renderFailure)
}
