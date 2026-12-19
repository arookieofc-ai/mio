import React from 'react'
import type { GitHubAssignableUser } from '../../../../../shared/github/pull-requests/pull-request-types'
import { getGitHubLabelColor } from '../../../../../shared/github/work-items/label-colors'
import type { GitHubWorkItem } from '../../../../../shared/github/work-items/work-item-types'
import type { TaskSourceContext } from '../../../../../shared/work-items/task-source-context'
import type { PullRequestPageProjectOrigin } from '../page-types'
import { PRAssigneesPanel } from '@/components/github/PRAssigneesPanel'
import { GitHubLabelChip } from '@/components/github/github-label-chip'
import { useTranslate } from '@/i18n/use-translate'
import { PRReviewersPanel } from '../reviewers/panel'

export function ConversationRightPanel({
  item,
  repoPath,
  sourceContext,
  projectOrigin,
  loading,
  onMutated,
  onReviewersRequested
}: {
  item: GitHubWorkItem
  repoPath: string | null
  sourceContext?: TaskSourceContext | null
  projectOrigin: PullRequestPageProjectOrigin | undefined
  loading: boolean
  onMutated: () => void
  onReviewersRequested: (reviewRequests: GitHubAssignableUser[]) => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <aside className="flex h-fit min-w-0 flex-col gap-5 @4xl/conversation:sticky @4xl/conversation:top-4">
      <PRReviewersPanel
        item={item}
        loading={loading}
        repoPath={repoPath}
        sourceContext={sourceContext}
        projectOrigin={projectOrigin}
        onReviewersRequested={onReviewersRequested}
        onMutated={onMutated}
      />
      <PRAssigneesPanel
        item={item}
        repoPath={repoPath}
        projectOrigin={projectOrigin}
        sourceContext={sourceContext}
        onMutated={onMutated}
      />
      <section>
        <h2 className="mb-2 text-2xs font-semibold tracking-wider text-muted-foreground uppercase">
          {t('auto.components.GitHubItemDialog.217e55d87c', 'Labels')}
        </h2>
        {item.labels.length > 0 ? (
          <ul className="flex flex-wrap gap-1.5">
            {item.labels.map((label) => (
              <li key={label} className="min-w-0">
                <GitHubLabelChip
                  name={label}
                  color={getGitHubLabelColor(item.labelColors, label)}
                  className="max-w-full wrap-anywhere whitespace-normal px-2 text-xs"
                />
              </li>
            ))}
          </ul>
        ) : (
          <div className="text-xs text-muted-foreground">
            {t('auto.components.GitHubItemDialog.886a64b081', 'None yet')}
          </div>
        )}
      </section>
    </aside>
  )
}
