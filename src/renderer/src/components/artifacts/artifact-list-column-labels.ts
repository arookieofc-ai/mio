import type { Translate } from '@/i18n/use-translate'
import type { ArtifactListSortField } from './artifact-list-view'

export const COLUMN_LABELS: Readonly<Record<ArtifactListSortField, (t: Translate) => string>> = {
  name: (t) => t('auto.components.artifacts.ArtifactListTableHeader.name', 'Name'),
  type: (t) => t('auto.components.artifacts.ArtifactListTableHeader.type', 'Type'),
  size: (t) => t('auto.components.artifacts.ArtifactListTableHeader.size', 'Size'),
  updated: (t) => t('auto.components.artifacts.ArtifactListTableHeader.updated', 'Updated'),
  expires: (t) => t('auto.components.artifacts.ArtifactListTableHeader.expires', 'Expires')
}
