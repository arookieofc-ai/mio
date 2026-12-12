import type { JiraIssue } from '../../../../../shared/jira/jira-types'
import type { Translate } from '@/i18n/use-translate'
import { ArrowRight, ExternalLink } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { openAppHttpLink } from '@/lib/browser/navigation/app-http-link-open'

export function renderJiraStartWorkspaceAction(
  issue: JiraIssue,
  onStartWorkspace: (issue: JiraIssue) => void,
  t: Translate
) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon-xs"
          onClick={(event) => {
            event.stopPropagation()
            onStartWorkspace(issue)
          }}
          aria-label={t('auto.components.TaskPage.ff90d0abc7', 'Start workspace from {{value0}}', {
            value0: issue.key
          })}
        >
          <ArrowRight className="size-3.5" />
        </Button>
      </TooltipTrigger>
      <TooltipContent side="bottom" sideOffset={6}>
        {t('auto.components.TaskPage.9497f2787c', 'Start workspace')}
      </TooltipContent>
    </Tooltip>
  )
}

export function renderJiraOpenIssueLink(issue: JiraIssue, t: Translate) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon-xs"
          onClick={(event) => {
            event.stopPropagation()
            openAppHttpLink(issue.url, { event })
          }}
          aria-label={t('auto.components.TaskPage.4ac8ff2275', 'Open {{value0}} in Jira', {
            value0: issue.key
          })}
        >
          <ExternalLink className="size-3.5" />
        </Button>
      </TooltipTrigger>
      <TooltipContent side="bottom" sideOffset={6}>
        {t('auto.components.TaskPage.eee68073b2', 'Open in Jira')}
      </TooltipContent>
    </Tooltip>
  )
}
