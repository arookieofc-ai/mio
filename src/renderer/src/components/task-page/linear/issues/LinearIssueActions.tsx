import { ArrowRight, ExternalLink, FolderOpen } from 'lucide-react'
import type { LinearIssue } from '../../../../../../shared/linear/issue-types'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipTrigger, TooltipContent } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { openAppHttpLink } from '@/lib/browser/navigation/app-http-link-open'

export function LinearIssueActions({
  issue,
  attached,
  attachedWorkspaceLabel,
  onOpenWorkspace,
  layout
}: {
  issue: LinearIssue
  attached: boolean
  attachedWorkspaceLabel: string | null
  onOpenWorkspace: (issue: LinearIssue) => void
  layout: 'board' | 'table'
}): React.JSX.Element {
  const t = useTranslate()
  const table = layout === 'table'
  const openVariant = table ? 'primary-raised' : 'default'
  const externalLink = (
    <Button
      variant="ghost"
      size="icon-xs"
      onClick={(event) => {
        event.stopPropagation()
        openAppHttpLink(issue.url, { event })
      }}
      aria-label={t('auto.components.TaskPage.246bd64aed', 'Open {{value0}} in Linear', {
        value0: issue.identifier
      })}
    >
      <ExternalLink className="size-3.5" />
    </Button>
  )
  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type={table ? 'button' : undefined}
            variant={attached ? openVariant : 'ghost'}
            size="icon-xs"
            data-contextual-tour-target="tasks-start-workspace"
            onClick={(event) => {
              event.stopPropagation()
              onOpenWorkspace(issue)
            }}
            aria-label={
              attached
                ? t(
                    'auto.components.TaskPage.linearOpenAttachedWorkspace',
                    'Open workspace attached to {{value0}}',
                    {
                      value0: issue.identifier
                    }
                  )
                : t('auto.components.TaskPage.ff90d0abc7', 'Start workspace from {{value0}}', {
                    value0: issue.identifier
                  })
            }
          >
            {attached ? <FolderOpen className="size-3.5" /> : <ArrowRight className="size-3.5" />}
          </Button>
        </TooltipTrigger>
        <TooltipContent side="bottom" sideOffset={6}>
          {attached
            ? ((table ? attachedWorkspaceLabel : null) ??
              t('auto.components.TaskPage.606a85c774', 'Open'))
            : t('auto.components.TaskPage.7d08e8be0f', 'Start')}
        </TooltipContent>
      </Tooltip>

      {table ? (
        <Tooltip>
          <TooltipTrigger asChild>{externalLink}</TooltipTrigger>
          <TooltipContent side="bottom" sideOffset={6}>
            {t('auto.components.TaskPage.6244a02f46', 'Open in Linear')}
          </TooltipContent>
        </Tooltip>
      ) : (
        externalLink
      )}
    </>
  )
}
