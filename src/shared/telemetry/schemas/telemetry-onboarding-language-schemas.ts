import { z } from 'zod'
import { telemetryEventProperties } from './telemetry-event-properties'

const createProperties = () => ({
  system_language: z.string().max(128).nullable(),
  system_language_supported: z.boolean(),
  detection_source: z.enum(['native', 'browser', 'browser-fallback']),
  effective_language: z.string().max(256)
})

export const onboardingLanguagePickerOpenedSchema = telemetryEventProperties(createProperties)
export const onboardingLanguageChangedSchema = telemetryEventProperties(() => ({
  ...createProperties(),
  selected_language: z.string().max(256)
}))
export const onboardingLanguageRequestedSchema = telemetryEventProperties(createProperties)
