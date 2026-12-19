import React from 'react'
import { FolderKanban } from 'lucide-react'
import type { RepoLabelsMetadataView } from '@/lib/work-items/github/useGitHubRepoMetadata'
import type { GitHubAssignableUser } from '../../../../../shared/github/pull-requests/pull-request-types'
import { useTranslate } from '@/i18n/use-translate'
import { GHEditSectionAssigneesColumn } from './gh-edit-section-assignees'
import { GHEditSectionLabelsColumn } from './gh-edit-section-labels'
import { GHEditSectionMetadataHeading } from './gh-edit-section-metadata-field'

export function GHEditSectionMetadata({
  layout,
  status,
  localLabels,
  labelColors,
  localAssignees,
  repoLabels,
  repoAssignees,
  repositoryLabelsUrl,
  attachedWorkspaceLabel,
  isAssigneesPending,
  isLabelsPending,
  assigneePopoverOpen,
  labelPopoverOpen,
  onAssigneeOpenChange,
  onLabelOpenChange,
  onAssigneeToggle,
  onLabelToggle
}: {
  layout: 'top-columns' | 'sidebar'
  status: React.ReactNode
  localLabels: string[]
  labelColors?: Readonly<Record<string, string>>
  localAssignees: string[]
  repoLabels: RepoLabelsMetadataView
  repoAssignees: { data: GitHubAssignableUser[]; loading: boolean; error: string | null }
  repositoryLabelsUrl: string | null
  attachedWorkspaceLabel?: string | null
  isAssigneesPending: boolean
  isLabelsPending: boolean
  assigneePopoverOpen: boolean
  labelPopoverOpen: boolean
  onAssigneeOpenChange: (open: boolean) => void
  onLabelOpenChange: (open: boolean) => void
  onAssigneeToggle: (login: string) => void
  onLabelToggle: (label: string) => void
}): React.JSX.Element {
  const t = useTranslate()
  const sidebar = layout === 'sidebar'
  const Container = sidebar ? 'div' : 'aside'
  return (
    <Container
      className={
        sidebar
          ? 'min-w-0 divide-y divide-border [&>section]:py-2.5 [&>section:first-child]:pt-0 [&>section:last-child]:pb-0'
          : 'grid grid-cols-2 gap-x-6 gap-y-5 text-[13px] sm:grid-cols-4'
      }
    >
      <section className="min-w-0">
        <GHEditSectionMetadataHeading
          title={t('auto.components.GitHubItemDialog.00ccdf9b5a', 'Status')}
          sidebar={sidebar}
        >
          {sidebar && status}
        </GHEditSectionMetadataHeading>
        {!sidebar && status}
      </section>
      <GHEditSectionAssigneesColumn
        sidebar={sidebar}
        localAssignees={localAssignees}
        repoAssignees={repoAssignees}
        isPending={isAssigneesPending}
        popoverOpen={assigneePopoverOpen}
        onPopoverOpenChange={onAssigneeOpenChange}
        onToggle={onAssigneeToggle}
      />
      <GHEditSectionLabelsColumn
        sidebar={sidebar}
        localLabels={localLabels}
        labelColors={labelColors}
        repoLabels={repoLabels}
        repositoryLabelsUrl={repositoryLabelsUrl}
        isPending={isLabelsPending}
        popoverOpen={labelPopoverOpen}
        onPopoverOpenChange={onLabelOpenChange}
        onToggle={onLabelToggle}
      />
      {!sidebar && (
        <section className="min-w-0">
          <GHEditSectionMetadataHeading
            title={t('auto.components.GitHubItemDialog.2e4d806c92', 'Workspace')}
            sidebar={false}
          />
          {attachedWorkspaceLabel ? (
            <div className="flex min-w-0 items-center gap-1.5 text-[12px] text-muted-foreground">
              <FolderKanban className="size-3.5 shrink-0" />
              <span className="truncate">{attachedWorkspaceLabel}</span>
            </div>
          ) : (
            <div className="text-[12px] text-muted-foreground">
              {t('auto.components.GitHubItemDialog.886a64b081', 'None yet')}
            </div>
          )}
        </section>
      )}
    </Container>
  )
}
