import { buildFeatureWallSetupChecklistCopy } from '../../../../../shared/feature-education/explore/feature-wall-setup-checklist-copy'
import type { FeatureWallSetupStep } from '../../../../../shared/feature-education/explore/feature-wall-setup-steps'
import { translate } from '@/i18n/i18n'
import { createLocalizedCatalog } from '@/i18n/localized-catalog'

type LocalizedFeatureWallSetupChecklistCopy = Pick<FeatureWallSetupStep, 'name' | 'description'>

const getLocalizedFeatureWallSetupChecklistCopyById = createLocalizedCatalog(() =>
  buildFeatureWallSetupChecklistCopy(translate)
)

export function getLocalizedFeatureWallSetupChecklistCopy(
  step: FeatureWallSetupStep
): LocalizedFeatureWallSetupChecklistCopy {
  return getLocalizedFeatureWallSetupChecklistCopyById()[step.id]
}
