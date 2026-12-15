import { Plus, Workflow } from 'lucide-react'
import { Button } from '../ui/button'
import { useTranslate } from '@/i18n/use-translate'

export function WorkflowEmptyState({
  hasRootPath,
  disabled,
  onCreateWorkflow
}: {
  hasRootPath: boolean
  disabled: boolean
  onCreateWorkflow: () => void
}): React.JSX.Element {
  const t = useTranslate()

  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-3 rounded-xl border border-dashed border-border bg-card/40 px-6 py-8 text-center">
      <div className="flex size-10 items-center justify-center rounded-lg border border-border bg-muted/40">
        <Workflow aria-hidden="true" className="size-5 text-muted-foreground" />
      </div>
      <div className="space-y-1">
        <h3 className="text-sm font-semibold text-foreground">
          {t('auto.components.workbench.flow.emptyTitle', 'No custom workflows yet')}
        </h3>
        <p className="text-xs leading-5 text-muted-foreground">
          {hasRootPath
            ? t(
                'auto.components.workbench.flow.emptyDescription',
                'Create a YAML workflow under .mio/workflows/ to customize your own steps, checks, and agents.'
              )
            : t(
                'auto.components.workbench.flow.emptyNoWorkspace',
                'Select a repository or folder below, then create a YAML workflow tailored to your project.'
              )}
        </p>
      </div>
      {hasRootPath ? (
        <Button type="button" size="sm" disabled={disabled} onClick={onCreateWorkflow}>
          <Plus className="size-3.5" />
          {t('auto.components.workbench.flow.createFirstWorkflow', 'Create Workflow YAML')}
        </Button>
      ) : null}
    </div>
  )
}
