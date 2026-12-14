import type { PersistedState } from '../../../shared/mio-profiles/persisted-state-types'
import {
  compareFeatureInteractionUsageBuckets,
  FEATURE_INTERACTION_USAGE_BUCKET_SPECS,
  getFeatureInteractionUsageBucket
} from '../../../shared/feature-education/interactions/feature-interaction-usage-buckets'
import { getFeatureInteractionCategory } from '../../../shared/feature-education/interactions/feature-interaction-categories'
import {
  incrementFeatureInteraction,
  normalizeFeatureInteractions,
  normalizeFeatureInteractionTelemetryBuckets
} from '../../../shared/feature-education/interactions/feature-interactions'
import type { FeatureInteractionId } from '../../../shared/feature-education/interactions/feature-interaction-catalog'
import { track } from '../../telemetry/client'
import { getCohortAtEmit } from '../../telemetry/cohort-classifier'

export type FeatureInteractionOperations = {
  state: PersistedState
  scheduleSave: (domains: readonly string[]) => void
  notifyUIChanged: () => void
  getUI: () => PersistedState['ui']
}

export function recordFeatureInteraction(
  operations: FeatureInteractionOperations,
  id: FeatureInteractionId,
  count = 1
): PersistedState['ui'] {
  const featureInteractions = normalizeFeatureInteractions(operations.state.ui?.featureInteractions)
  const telemetryBuckets = normalizeFeatureInteractionTelemetryBuckets(
    operations.state.featureInteractionTelemetryBuckets
  )
  const existing = featureInteractions[id]
  const previousCount = existing?.interactionCount ?? 0
  const nextCount = previousCount + count
  const previousBucket = getFeatureInteractionUsageBucket(previousCount)
  const firstBucket = getFeatureInteractionUsageBucket(previousCount + 1)
  const lastEmittedBucket = telemetryBuckets[id] ?? null
  const reached = FEATURE_INTERACTION_USAGE_BUCKET_SPECS.filter(
    ({ bucket, min }) =>
      (bucket === firstBucket || (min > previousCount && min <= nextCount)) &&
      (lastEmittedBucket === null ||
        compareFeatureInteractionUsageBuckets(bucket, lastEmittedBucket) > 0)
  )
  const latest = reached.at(-1)

  operations.state.ui = {
    ...operations.state.ui,
    featureInteractions: incrementFeatureInteraction(featureInteractions, id, count)
  }
  operations.state.featureInteractionTelemetryBuckets = latest
    ? { ...telemetryBuckets, [id]: latest.bucket }
    : telemetryBuckets
  operations.scheduleSave(['ui', 'featureInteractionTelemetryBuckets'])
  // Count-only telemetry must not rehydrate the renderer; notify only on first sight.
  if (!existing) {
    operations.notifyUIChanged()
  }

  for (const { bucket } of reached) {
    track('feature_interaction_usage_bucket_reached', {
      feature_id: id,
      feature_category: getFeatureInteractionCategory(id),
      count_bucket: bucket,
      bucket_source:
        lastEmittedBucket === null && previousBucket === bucket
          ? 'observed_existing'
          : 'crossed_now',
      ...getCohortAtEmit()
    })
  }
  return operations.getUI()
}
