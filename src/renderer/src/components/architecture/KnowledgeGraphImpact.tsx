import { FilePenLine, GitFork, Unplug } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useTranslate } from '@/i18n/use-translate'
import type { KnowledgeCanvas } from '../../../../shared/architecture/knowledge-graph-canvas'
import { ChangeScopes } from './ArchitectureToolbar'
import { ImpactFilePicker } from './ImpactFilePicker'
import type { knowledgeGraphChanges } from './knowledge-graph-changes'
import type { ArchitectureChanges } from './use-architecture-changes'

export function KnowledgeGraphImpact({
  changes,
  scope,
  impact,
  onChoose
}: {
  changes: ArchitectureChanges
  scope: ReturnType<typeof knowledgeGraphChanges>
  impact?: KnowledgeCanvas['impact']
  onChoose: (path?: string) => void
}) {
  const t = useTranslate()
  const { files, selected, included, truncated } = scope
  const { data } = changes
  const hint = !data
    ? t('architecture.loading', 'Reading changes…')
    : data.unavailable
      ? t('architecture.unavailable', 'Changes unavailable. Choose another scope or refresh.')
      : !files.length
        ? t('architecture.noChanges', 'No file changes recorded in this scope.')
        : null
  return (
    <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2">
      <ChangeScopes
        changes={changes}
        onSelect={(selection) => {
          changes.setSelection(selection)
          onChoose()
        }}
      />
      {files.length > 1 && (
        <ImpactFilePicker files={files} selected={selected} onChoose={onChoose} />
      )}
      {hint ? (
        <span className="text-muted-foreground">{hint}</span>
      ) : (
        impact && (
          <>
            <span className="inline-flex items-center gap-1.5">
              <FilePenLine className="size-3.5 text-chart-1" />
              {t('architecture.knowledgeMatched', '{{matched}} of {{total}} files mapped', {
                matched: included.length - impact.unmatched.length,
                total: included.length
              })}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <GitFork className="size-3.5 text-status-warning-text" />
              {t(
                'architecture.knowledgeDependents',
                'Potential dependents · {{direct}} direct · {{indirect}} indirect',
                {
                  direct: impact.direct,
                  indirect: impact.indirect
                }
              )}
            </span>
            {impact.unmatched.length > 0 && (
              <Popover>
                <PopoverTrigger asChild>
                  <Button size="xs" variant="ghost-muted">
                    <Unplug />
                    {t('architecture.unmapped', 'Unmapped · {{count}}', {
                      count: impact.unmatched.length
                    })}
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="max-w-[90vw]">
                  <ul
                    className="scrollbar-sleek max-h-64 space-y-1 overflow-y-auto font-mono text-xs break-all"
                    dir="ltr"
                  >
                    {impact.unmatched.map((index) => (
                      <li key={index}>{included[index]?.path}</li>
                    ))}
                  </ul>
                </PopoverContent>
              </Popover>
            )}
          </>
        )
      )}
      {truncated && (
        <span className="text-status-warning-text">
          {t(
            'architecture.truncated',
            'Coverage is partial. Some files or relationships may be missing.'
          )}
        </span>
      )}
    </div>
  )
}
