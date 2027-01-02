import { z } from 'zod'
import { lazyStrictZodObject } from '../schema/lazy-zod-schema'

import type { eventSchemas } from './telemetry-event-registry'

export type EventMap = { [N in keyof typeof eventSchemas]: z.infer<(typeof eventSchemas)[N]> }
export type EventName = keyof EventMap
export type EventProps<N extends EventName> = EventMap[N]

// Inject only declared fields; strict schemas reject undeclared cohort properties.
// Derived from the compile-time-verified roster so importing this module does not materialize all event schemas.
const COHORT_EXTENDED_EVENTS = [
  'app_opened',
  'app_starred_mio',
  'star_nag_outcome',
  'feature_interaction_usage_bucket_reached',
  'repo_added',
  'add_repo_setup_step_action',
  'add_repo_existing_workspaces_detected',
  'add_repo_default_checkout_handoff',
  'add_repo_nested_scan_result',
  'add_repo_nested_import_action',
  'add_repo_nested_import_result',
  'workspace_created',
  'workspace_create_failed',
  'setup_script_prompt_shown',
  'setup_script_prompt_action',
  'agent_started',
  'agent_prompt_sent',
  'agent_error',
  'mio_cli_feature_tip_shown',
  'mio_cli_feature_tip_setup_clicked',
  'mio_cli_feature_tip_setup_result',
  'cmd_j_palette_feature_tip_shown',
  'cmd_j_palette_feature_tip_acknowledged',
  'chat_ui_feature_tip_shown',
  'chat_ui_feature_tip_action',
  'chat_ui_feature_tip_exposure',
  'agent_default_surface_changed'
] as const

type _CohortExtendedRoster = (typeof COHORT_EXTENDED_EVENTS)[number]
// Strict empty payloads infer string index signatures; exclude those from keyed rosters.
type _KnownPayloadKeys<T> = string extends keyof T ? never : keyof T
type _DerivedCohortExtendedEvents = {
  [N in EventName]: 'nth_repo_added' extends _KnownPayloadKeys<EventMap[N]> ? N : never
}[EventName]
type _CohortExtendedRosterSync = _CohortExtendedRoster extends _DerivedCohortExtendedEvents
  ? _DerivedCohortExtendedEvents extends _CohortExtendedRoster
    ? true
    : never
  : never
const _cohortExtendedRosterSyncCheck: _CohortExtendedRosterSync = true
void _cohortExtendedRosterSyncCheck

// Catch removed cohort fields at compile time; optional fields would hide the drift at runtime.
const ONBOARDING_COHORT_EVENTS = [
  'onboarding_started',
  'onboarding_step_viewed',
  'onboarding_step_completed',
  'onboarding_step_skipped',
  'onboarding_tour_outcome',
  'onboarding_step4_path_clicked',
  'onboarding_step4_path_failed',
  'onboarding_task_sources_snapshot',
  'onboarding_windows_terminal_snapshot',
  'onboarding_completed',
  'onboarding_dismissed',
  'onboarding_agent_picked',
  'onboarding_ghostty_discovered',
  'onboarding_ghostty_import_clicked',
  'onboarding_ghostty_import_failed',
  'onboarding_feature_setup_toggled',
  'onboarding_feature_setup_run',
  'onboarding_feature_setup_terminal_opened',
  'onboarding_feature_setup_terminal_interacted'
] as const
type _OnboardingCohortRoster = (typeof ONBOARDING_COHORT_EVENTS)[number]
type _DerivedOnboardingCohortEvents = {
  [N in EventName]: 'cohort' extends _KnownPayloadKeys<EventMap[N]> ? N : never
}[EventName]
type _OnboardingCohortRosterSync = _OnboardingCohortRoster extends _DerivedOnboardingCohortEvents
  ? _DerivedOnboardingCohortEvents extends _OnboardingCohortRoster
    ? true
    : never
  : never
const _onboardingCohortRosterSyncCheck: _OnboardingCohortRosterSync = true
void _onboardingCohortRosterSyncCheck

// Only official CI builds transmit; contributor/dev builds console-mirror, so no env discriminator is needed.
export const commonPropsSchema = lazyStrictZodObject(() => ({
  app_version: z.string().max(64),
  platform: z.string().max(64),
  arch: z.string().max(64),
  os_release: z.string().max(64),
  // Empty IDs merge unrelated users/sessions in analytics.
  install_id: z.string().min(1).max(64),
  session_id: z.string().min(1).max(64),
  mio_channel: z.enum(['stable', 'rc']),
  onboarding_language_v1: z.enum(['control', 'treatment']).optional(),
  chat_ui_launch_tip_v1: z
    .enum([
      'control',
      'treatment',
      'treatment-live-switch',
      'treatment-swapped-buttons',
      'treatment-center'
    ])
    .optional(),
  chat_ui_launch_tip_button_emphasis_v1: z.enum(['normal', 'swapped']).optional(),
  chat_ui_launch_tip_rollout_v1: z.enum(['control', 'treatment']).optional(),
  chat_ui_launch_tip_targeting_v1: z.enum(['all', 'eligible-harnesses', 'not-switched']).optional()
}))
export type CommonProps = z.infer<typeof commonPropsSchema>
