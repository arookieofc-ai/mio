import React from 'react'
import { ChevronDown, LoaderCircle } from 'lucide-react'
import { Popover, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/class-names'
import type { GitHubAssignableUser } from '../../../../../shared/github/pull-requests/pull-request-types'
import { useTranslate } from '@/i18n/use-translate'
import {
  GHEditSectionMetadataEditTrigger,
  GHEditSectionMetadataHeading,
  GHEditSectionMetadataPickerContent
} from './gh-edit-section-metadata-field'

const checkIcon = (
  <svg className="size-2.5" viewBox="0 0 12 12" fill="none">
    <path
      d="M2 6l3 3 5-5"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
)

type AssigneesPickerProps = {
  localAssignees: string[]
  repoAssignees: { data: GitHubAssignableUser[]; loading: boolean; error: string | null }
  isPending: boolean
  popoverOpen: boolean
  onPopoverOpenChange: (open: boolean) => void
  onToggle: (login: string) => void
}

function renderAssigneesPicker(
  layout: 'sidebar' | 'column' | 'pill',
  localAssignees: AssigneesPickerProps['localAssignees'],
  repoAssignees: AssigneesPickerProps['repoAssignees'],
  onToggle: AssigneesPickerProps['onToggle']
): React.JSX.Element {
  const sidebar = layout === 'sidebar'
  return (
    <GHEditSectionMetadataPickerContent align={layout === 'pill' ? 'start' : 'end'}>
      {repoAssignees.error ? (
        <div className="px-2 py-3 text-center text-[12px] text-destructive">
          {repoAssignees.error}
        </div>
      ) : (
        <div>
          {repoAssignees.data.map((user) => (
            <button
              key={user.login}
              type="button"
              onClick={() => onToggle(user.login)}
              aria-pressed={sidebar ? localAssignees.includes(user.login) : undefined}
              className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-[12px] hover:bg-accent"
            >
              <span
                className={cn(
                  'flex size-3.5 items-center justify-center rounded-sm border',
                  localAssignees.includes(user.login)
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-input'
                )}
              >
                {localAssignees.includes(user.login) && checkIcon}
              </span>
              <span className={layout === 'pill' ? 'min-w-0 flex-1' : 'min-w-0 flex-1 text-left'}>
                <span className="block truncate">{user.login}</span>
                {user.name && (
                  <span className="block truncate text-[11px] text-muted-foreground">
                    {user.name}
                  </span>
                )}
              </span>
            </button>
          ))}
        </div>
      )}
    </GHEditSectionMetadataPickerContent>
  )
}

export function GHEditSectionAssigneesColumn({
  sidebar,
  localAssignees,
  repoAssignees,
  isPending,
  popoverOpen,
  onPopoverOpenChange,
  onToggle
}: AssigneesPickerProps & { sidebar: boolean }): React.JSX.Element {
  const t = useTranslate()
  return (
    <section className="min-w-0">
      <GHEditSectionMetadataHeading
        title={t('auto.components.GitHubItemDialog.83ac703dda', 'Assignees')}
        sidebar={sidebar}
      >
        <Popover open={popoverOpen} onOpenChange={onPopoverOpenChange}>
          <GHEditSectionMetadataEditTrigger
            label={t('auto.components.GitHubItemDialog.76adcf5fe2', 'Edit assignees')}
            sidebar={sidebar}
            isPending={isPending}
            disabled={isPending || repoAssignees.loading}
          />
          {renderAssigneesPicker(
            sidebar ? 'sidebar' : 'column',
            localAssignees,
            repoAssignees,
            onToggle
          )}
        </Popover>
      </GHEditSectionMetadataHeading>
      {localAssignees.length === 0 ? (
        <div className="text-[12px] text-muted-foreground">
          {t('auto.components.GitHubItemDialog.c67de9e2fe', 'No one assigned')}
        </div>
      ) : (
        <ul className={cn('flex flex-col', sidebar ? 'mt-1 gap-1' : 'gap-1.5')}>
          {localAssignees.map((login) => {
            const user = repoAssignees.data.find((u) => u.login === login)
            return (
              <li key={login} className="flex min-w-0 items-center gap-2">
                {user?.avatarUrl ? (
                  <img
                    src={user.avatarUrl}
                    alt=""
                    className="size-5 shrink-0 rounded-full border border-border/40 object-cover"
                  />
                ) : (
                  <div className="size-5 shrink-0 rounded-full bg-muted" />
                )}
                <span
                  className={cn(
                    'min-w-0 font-medium text-foreground',
                    sidebar ? 'wrap-anywhere text-xs' : 'truncate text-[12px]'
                  )}
                >
                  {login}
                </span>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

export function GHEditSectionAssigneesPill({
  localAssignees,
  repoAssignees,
  isPending,
  popoverOpen,
  onPopoverOpenChange,
  onToggle
}: AssigneesPickerProps): React.JSX.Element {
  const t = useTranslate()
  return (
    <Popover open={popoverOpen} onOpenChange={onPopoverOpenChange}>
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={isPending || repoAssignees.loading}
          className="group/assignees inline-flex items-center gap-1 rounded-full border border-border/30 bg-muted/20 px-2 py-0.5 text-[11px] transition hover:brightness-125 hover:ring-1 hover:ring-white/10 disabled:opacity-50"
        >
          {localAssignees.length === 0 ? (
            <span className="text-muted-foreground">
              {t('auto.components.GitHubItemDialog.c6f37a563d', '+ Assignee')}
            </span>
          ) : (
            localAssignees.map((login) => (
              <span key={login} className="text-[10px] text-muted-foreground">
                {login}
              </span>
            ))
          )}
          {isPending ? (
            <LoaderCircle className="size-3 animate-spin text-muted-foreground" />
          ) : (
            <ChevronDown className="size-2.5 opacity-50" />
          )}
        </button>
      </PopoverTrigger>
      {renderAssigneesPicker('pill', localAssignees, repoAssignees, onToggle)}
    </Popover>
  )
}
