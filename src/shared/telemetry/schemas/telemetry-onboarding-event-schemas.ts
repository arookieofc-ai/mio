import { z } from 'zod'
import { lazyZodEnum, lazyZodSchema } from '../../schema/lazy-zod-schema'
import { telemetryEventProperties } from './telemetry-event-properties'
import { FEATURE_WALL_MAX_DWELL_MS } from '../../feature-education/explore/feature-wall-telemetry'
import type { DiscoveryStatusEmitted } from '../../onboarding/onboarding-state-types'
import type {
  PathSource,
  ShellHydrationFailureReason
} from '../../shell/launch/shell-path-hydration-types'
import { agentKindSchema, featureWallTourDepthStepSchema } from './telemetry-property-schemas'
import {
  cohortSchema,
  hasMatchingOnboardingFeatureSetupSelectedCount,
  onboardingChecklistItemSchema,
  onboardingFailureReasonSchema,
  onboardingFeatureSetupFeatureSchema,
  onboardingFeatureSetupSelectedCountRefinement,
  onboardingFeatureSetupSelectionSchema,
  type OnboardingFeatureSetupSelectionTelemetry,
  onboardingPathSchema,
  onboardingStepSchema,
  onboardingTaskSourcesExitActionSchema,
  onboardingTaskSourcesGithubStatusSchema,
  onboardingTaskSourcesLinearStatusSchema,
  onboardingTourOutcomeSchema,
  onboardingValueKindSchema,
  onboardingWindowsTerminalExitActionSchema,
  onboardingWindowsTerminalRightClickSchema,
  onboardingWindowsTerminalShellSchema
} from './telemetry-onboarding-foundation-schemas'

type ExactSync<A, B> = A extends B ? (B extends A ? true : never) : never

// Use one button/keyboard shape so skip/dismiss paths need no schema migration.
export const advancedViaSchema = lazyZodSchema(() => z.enum(['button', 'keyboard']).optional())

const stepExitProperties = () => ({
  duration_ms: z.number().int().nonnegative().optional(),
  advanced_via: advancedViaSchema,
  cohort: cohortSchema
})

export const onboardingStartedSchema = telemetryEventProperties(() => ({
  resumed_from_step: onboardingStepSchema.optional(),
  cohort: cohortSchema
}))
export const onboardingStepViewedSchema = telemetryEventProperties(() => ({
  step: onboardingStepSchema,
  value_kind: onboardingValueKindSchema,
  cohort: cohortSchema
}))
const onboardingStepOutcomeProperties = () => ({
  step: onboardingStepSchema,
  value_kind: onboardingValueKindSchema,
  ...stepExitProperties()
})

export const onboardingStepCompletedSchema = telemetryEventProperties(
  onboardingStepOutcomeProperties
)
export const onboardingStepSkippedSchema = telemetryEventProperties(onboardingStepOutcomeProperties)
export type OnboardingTourOutcomeTelemetry = {
  outcome: z.infer<typeof onboardingTourOutcomeSchema>
  tour_dwell_ms?: number
  furthest_step?: z.infer<typeof featureWallTourDepthStepSchema>
  visited_workflow_count?: number
  visited_substep_count?: number
  completed_workflow_count?: number
  completed_substep_count?: number
}

export function validateOnboardingTourOutcome(
  props: OnboardingTourOutcomeTelemetry,
  ctx: z.RefinementCtx
): void {
  if (props.outcome !== 'skipped_intro') {
    return
  }
  for (const key of [
    'tour_dwell_ms',
    'furthest_step',
    'visited_workflow_count',
    'visited_substep_count',
    'completed_workflow_count',
    'completed_substep_count'
  ] as const) {
    if (props[key] !== undefined) {
      ctx.addIssue({
        code: 'custom',
        path: [key],
        message: `${key} is only valid after the inline tour starts`
      })
    }
  }
}

export const onboardingTourOutcomeEventSchema = lazyZodSchema(() => {
  const dwellMs = z.number().int().min(0).max(FEATURE_WALL_MAX_DWELL_MS).optional()
  const workflowCount = z.number().int().min(0).max(5).optional()
  const substepCount = z.number().int().min(0).max(9).optional()
  return z
    .strictObject({
      outcome: onboardingTourOutcomeSchema,
      intro_duration_ms: dwellMs,
      tour_dwell_ms: dwellMs,
      furthest_step: featureWallTourDepthStepSchema.optional(),
      visited_workflow_count: workflowCount,
      visited_substep_count: substepCount,
      completed_workflow_count: workflowCount,
      completed_substep_count: substepCount,
      advanced_via: advancedViaSchema,
      cohort: cohortSchema
    })
    .superRefine(validateOnboardingTourOutcome)
})
export const onboardingStep4PathClickedSchema = telemetryEventProperties(() => ({
  path: onboardingPathSchema,
  cohort: cohortSchema
}))
export const onboardingStep4PathFailedSchema = telemetryEventProperties(() => ({
  path: onboardingPathSchema,
  reason: onboardingFailureReasonSchema,
  cohort: cohortSchema
}))
export const onboardingTaskSourcesSnapshotSchema = telemetryEventProperties(() => ({
  github_status: onboardingTaskSourcesGithubStatusSchema,
  linear_status: onboardingTaskSourcesLinearStatusSchema,
  exit_action: onboardingTaskSourcesExitActionSchema,
  ...stepExitProperties()
}))
export const onboardingWindowsTerminalSnapshotSchema = telemetryEventProperties(() => ({
  default_shell: onboardingWindowsTerminalShellSchema,
  right_click_behavior: onboardingWindowsTerminalRightClickSchema,
  exit_action: onboardingWindowsTerminalExitActionSchema,
  ...stepExitProperties()
}))
// Why: no `is_git_repo` here; the signal moved to `repo_added.is_git_repo`.
export const onboardingCompletedSchema = telemetryEventProperties(() => ({
  path: onboardingPathSchema.or(z.literal('workspace')),
  total_duration_ms: z.number().int().nonnegative(),
  cohort: cohortSchema
}))
export const onboardingDismissedSchema = telemetryEventProperties(() => ({
  last_step: onboardingStepSchema,
  ...stepExitProperties()
}))
export const activationChecklistItemCompletedSchema = telemetryEventProperties(() => ({
  item: onboardingChecklistItemSchema,
  time_since_completed_ms: z.number().int().nonnegative()
}))

// Distinguish shell-hydration failure from an absent binary; see docs/agent-on-path-detection.md.
export const pathSourceSchema = lazyZodEnum(['shell_hydrate', 'sync_seed_only'])
export const pathFailureReasonSchema = lazyZodEnum([
  'none',
  'no_shell',
  'timeout',
  'spawn_error',
  'empty_path'
])

export type _PathFailureReasonSync = ExactSync<
  z.infer<typeof pathFailureReasonSchema>,
  ShellHydrationFailureReason
>
export const _pathFailureReasonSyncCheck: _PathFailureReasonSync = true
void _pathFailureReasonSyncCheck

export type _PathSourceSync = ExactSync<z.infer<typeof pathSourceSchema>, PathSource>
export const _pathSourceSyncCheck: _PathSourceSync = true
void _pathSourceSyncCheck

// Record picks at click time, including mind changes; keep agent_kind closed through tuiAgentToAgentKind.
export const onboardingAgentPickedSchema = telemetryEventProperties(() => ({
  agent_kind: agentKindSchema,
  on_path: z.boolean(),
  detected_count: z.number().int().nonnegative(),
  // `'pending'` when detection is still running at click time (picked-before-detection vs picked-the-only-agent).
  detection_state: z.enum(['complete', 'pending']),
  // `true` when the agent lived under the "Show N more" disclosure — signals demand for less-popular agents.
  from_collapsed_section: z.boolean(),
  // Optional so pre-deploy events still validate; see docs/agent-on-path-detection.md.
  path_source: pathSourceSchema.optional(),
  path_failure_reason: pathFailureReasonSchema.optional(),
  cohort: cohortSchema
}))

// Discovery mirrors ThemeStep; failed is an import outcome recorded separately.
export const ghosttyDiscoveryStateSchema = lazyZodEnum(['found', 'absent', 'imported'])

export type _GhosttyDiscoveryStateSync = ExactSync<
  z.infer<typeof ghosttyDiscoveryStateSchema>,
  DiscoveryStatusEmitted
>
export const _ghosttyDiscoveryStateSyncCheck: _GhosttyDiscoveryStateSync = true
void _ghosttyDiscoveryStateSyncCheck

export const onboardingGhosttyDiscoveredSchema = telemetryEventProperties(() => ({
  state: ghosttyDiscoveryStateSchema,
  // Bucketed not raw: exact group counts fingerprint heavy customizers.
  field_group_count_bucket: z.enum(['0', '1-3', '4-7', '8+']),
  cohort: cohortSchema
}))
export const onboardingGhosttyImportClickedSchema = telemetryEventProperties(() => ({
  cohort: cohortSchema
}))

export const onboardingGhosttyImportFailedSchema = telemetryEventProperties(() => ({
  // `'no_config'` is reserved for future use; call sites currently emit `'empty_diff'` or `'unknown'`.
  reason: z.enum(['no_config', 'empty_diff', 'unknown']),
  cohort: cohortSchema
}))
export const onboardingFeatureSetupToggledSchema = telemetryEventProperties(() => ({
  feature: onboardingFeatureSetupFeatureSchema,
  selected: z.boolean(),
  cohort: cohortSchema
}))

function withFeatureSetupSelectionCheck<
  T extends z.ZodType<OnboardingFeatureSetupSelectionTelemetry>
>(build: () => T) {
  return lazyZodSchema(() =>
    build().refine(
      hasMatchingOnboardingFeatureSetupSelectedCount,
      onboardingFeatureSetupSelectedCountRefinement
    )
  )
}

export const onboardingFeatureSetupRunSchema = withFeatureSetupSelectionCheck(() =>
  z.strictObject({
    ...onboardingFeatureSetupSelectionSchema,
    cli_touched: z.boolean(),
    skill_install_result: z.enum([
      'installed',
      'needs_attention',
      'update_server',
      'connect_host',
      'failed'
    ]),
    computer_use_permissions_opened: z.boolean(),
    warning_count: z.number().int().nonnegative(),
    cohort: cohortSchema
  })
)
export const onboardingFeatureSetupTerminalOpenedSchema = withFeatureSetupSelectionCheck(() =>
  z.strictObject({ ...onboardingFeatureSetupSelectionSchema, cohort: cohortSchema })
)
export const onboardingFeatureSetupTerminalInteractedSchema = withFeatureSetupSelectionCheck(() =>
  z.strictObject({
    ...onboardingFeatureSetupSelectionSchema,
    method: z.enum(['keyboard', 'pointer']),
    cohort: cohortSchema
  })
)
