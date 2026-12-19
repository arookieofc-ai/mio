import { FileText, GitCompareArrows, Network, Workflow } from 'lucide-react'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { useTranslate } from '@/i18n/use-translate'

export type ArchitectureSection = 'map' | 'compare' | 'report' | 'knowledge'

export function ArchitectureSections({
  section,
  onSelect
}: {
  section: ArchitectureSection
  onSelect: (section: ArchitectureSection) => void
}) {
  const t = useTranslate()
  return (
    <SegmentedControl<ArchitectureSection>
      size="xs"
      wrap
      className="max-w-full"
      ariaLabel={t('architecture.view', 'Architecture view')}
      value={section}
      onValueChange={onSelect}
      options={[
        {
          value: 'map',
          label: t('architecture.graphTab', 'Map'),
          icon: <Network className="size-3.5" />
        },
        {
          value: 'compare',
          label: t('architecture.compareTab', 'Compare snapshots'),
          icon: <GitCompareArrows className="size-3.5" />
        },
        {
          value: 'report',
          label: t('architecture.reportTab', 'Impact report'),
          icon: <FileText className="size-3.5" />
        },
        {
          value: 'knowledge',
          label: t('architecture.knowledgeTab', 'Knowledge graph'),
          icon: <Workflow className="size-3.5" />
        }
      ]}
    />
  )
}
