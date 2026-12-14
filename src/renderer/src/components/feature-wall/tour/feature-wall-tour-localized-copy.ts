import {
  buildAgentsSteps,
  type AgentsStepId
} from '../../../../../shared/feature-education/explore/agents-orchestration-steps'
import {
  buildFeatureWallTileTitles,
  type FeatureWallMediaTileId
} from '../../../../../shared/feature-education/explore/feature-wall-tiles'
import {
  buildFeatureWallWorkflows,
  type FeatureWallWorkflowId
} from '../../../../../shared/feature-education/explore/feature-wall-workflows'
import {
  buildReviewSteps,
  type ReviewStepId
} from '../../../../../shared/feature-education/explore/review-steps'
import {
  buildWorkbenchSteps,
  type WorkbenchStepId
} from '../../../../../shared/feature-education/explore/workbench-steps'
import { translate } from '@/i18n/i18n'
import { createLocalizedCatalog } from '@/i18n/localized-catalog'

type FeatureWallTourStepId = AgentsStepId | WorkbenchStepId | ReviewStepId

type LocalizedWorkflowCopy = { title: string; lede: string }
type LocalizedStepCopy = { name: string; subtitle: string; description: string }

// Rebuild localized copy on the same language/resource changes as the other UI catalogs.
const getWorkflowCopyById = createLocalizedCatalog(() =>
  Object.fromEntries(
    buildFeatureWallWorkflows(translate).map(({ id, title, lede }) => [id, { title, lede }])
  )
)

const getStepCopyById = createLocalizedCatalog(() =>
  Object.fromEntries(
    [
      ...buildAgentsSteps(translate),
      ...buildWorkbenchSteps(translate),
      ...buildReviewSteps(translate)
    ].map(({ id, name, subtitle, description }) => [id, { name, subtitle, description }])
  )
)

const getTileTitleById = createLocalizedCatalog(() => buildFeatureWallTileTitles(translate))

export function getLocalizedFeatureWallWorkflowCopy(
  id: FeatureWallWorkflowId
): LocalizedWorkflowCopy {
  return getWorkflowCopyById()[id]
}

export function getLocalizedFeatureWallStepCopy(id: FeatureWallTourStepId): LocalizedStepCopy {
  return getStepCopyById()[id]
}

export function getLocalizedFeatureWallTileTitle(id: FeatureWallMediaTileId): string {
  return getTileTitleById()[id]
}
