import React, { useMemo, useCallback, useId } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { LoaderCircle, Check } from 'lucide-react'
import { GitHubLabelChip, GitHubLabelColorDot } from '@/components/github/github-label-chip'
import { cn } from '@/lib/class-names'
import type { GitHubAssignableUser } from '../../../../../../shared/github/pull-requests/pull-request-types'
import { getGitHubLabelColor } from '../../../../../../shared/github/work-items/label-colors'
import { GitHubAssigneeAvatar } from '../listing/Avatars'

export function GitHubIssueLabelSelector({
  labels,
  labelColors,
  selectedLabels,
  loading,
  error,
  disabled,
  onChange
}: {
  labels: string[]
  labelColors?: Readonly<Record<string, string>>
  selectedLabels: string[]
  loading: boolean
  error: string | null
  disabled: boolean
  onChange: (labels: string[]) => void
}): React.JSX.Element {
  const t = useTranslate()
  const id = useId()
  const selectedSet = useMemo(() => new Set(selectedLabels), [selectedLabels])
  const toggleLabel = useCallback(
    (label: string) => {
      onChange(
        selectedSet.has(label)
          ? selectedLabels.filter((name) => name !== label)
          : [...selectedLabels, label]
      )
    },
    [onChange, selectedLabels, selectedSet]
  )
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <Label htmlFor={id} variant="settings">
        {t('auto.components.TaskPage.d0ca4aa1d0', 'Labels')}
      </Label>
      <Popover>
        <PopoverTrigger asChild>
          <Button
            id={id}
            type="button"
            variant="outline"
            aria-describedby={`${id}-value`}
            aria-busy={loading}
            disabled={disabled}
            className="h-auto min-h-9 justify-start text-left"
          >
            <span id={`${id}-value`} className="flex min-w-0 flex-wrap gap-1.5">
              {selectedLabels.length === 0 ? (
                <span className="text-muted-foreground">
                  {t('auto.components.TaskPage.5ebff3a0aa', 'None')}
                </span>
              ) : (
                selectedLabels.map((label) => (
                  <GitHubLabelChip
                    key={label}
                    name={label}
                    color={getGitHubLabelColor(labelColors, label)}
                    className="max-w-full truncate px-2 text-2xs"
                  />
                ))
              )}
            </span>
            {loading ? (
              <LoaderCircle aria-hidden="true" className="ml-auto size-3.5 animate-spin" />
            ) : null}
          </Button>
        </PopoverTrigger>
        <PopoverContent
          wheelScroll
          className="w-64 max-w-(--radix-popover-content-available-width)"
          align="start"
        >
          <div className="popover-scroll-content scrollbar-sleek p-1">
            {error ? (
              <div className="px-2 py-2 text-xs text-destructive">{error}</div>
            ) : !loading && labels.length === 0 ? (
              <div className="px-2 py-2 text-xs text-muted-foreground">
                {t('auto.components.TaskPage.b36f4bf9de', 'No labels.')}
              </div>
            ) : (
              labels.map((label) => (
                <button
                  key={label}
                  type="button"
                  aria-pressed={selectedSet.has(label)}
                  onClick={() => toggleLabel(label)}
                  className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-xs hover:bg-accent"
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      'flex size-3.5 shrink-0 items-center justify-center rounded-sm border',
                      selectedSet.has(label)
                        ? 'border-primary bg-primary text-primary-foreground'
                        : 'border-input'
                    )}
                  >
                    {selectedSet.has(label) ? <Check className="size-2.5" /> : null}
                  </span>
                  <GitHubLabelColorDot color={getGitHubLabelColor(labelColors, label)} />
                  <span className="min-w-0 truncate">{label}</span>
                </button>
              ))
            )}
          </div>
        </PopoverContent>
      </Popover>
    </div>
  )
}

export function GitHubIssueAssigneeSelector({
  assignees,
  selectedAssignees,
  loading,
  error,
  disabled,
  onChange
}: {
  assignees: GitHubAssignableUser[]
  selectedAssignees: GitHubAssignableUser[]
  loading: boolean
  error: string | null
  disabled: boolean
  onChange: (assignees: GitHubAssignableUser[]) => void
}): React.JSX.Element {
  const t = useTranslate()
  const id = useId()
  const selectedLogins = useMemo(
    () => new Set(selectedAssignees.map((assignee) => assignee.login.toLowerCase())),
    [selectedAssignees]
  )
  const toggleAssignee = useCallback(
    (assignee: GitHubAssignableUser) => {
      const key = assignee.login.toLowerCase()
      onChange(
        selectedLogins.has(key)
          ? selectedAssignees.filter((current) => current.login.toLowerCase() !== key)
          : [...selectedAssignees, assignee]
      )
    },
    [onChange, selectedAssignees, selectedLogins]
  )
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <Label htmlFor={id} variant="settings">
        {t('auto.components.TaskPage.8aba10579d', 'Assignees')}
      </Label>
      <Popover>
        <PopoverTrigger asChild>
          <Button
            id={id}
            type="button"
            variant="outline"
            aria-describedby={`${id}-value`}
            aria-busy={loading}
            disabled={disabled}
            className="h-auto min-h-9 justify-start text-left"
          >
            <span id={`${id}-value`} className="flex min-w-0 items-center gap-1.5">
              {selectedAssignees.length === 0 ? (
                <span className="text-muted-foreground">
                  {t('auto.components.TaskPage.42a9160321', 'Unassigned')}
                </span>
              ) : (
                <>
                  <span aria-hidden="true" className="flex -space-x-1">
                    {selectedAssignees.slice(0, 3).map((assignee) => (
                      <GitHubAssigneeAvatar key={assignee.login} assignee={assignee} />
                    ))}
                  </span>
                  <span className="min-w-0 truncate text-xs">
                    {selectedAssignees.map((assignee) => assignee.login).join(', ')}
                  </span>
                </>
              )}
            </span>
            {loading ? (
              <LoaderCircle aria-hidden="true" className="ml-auto size-3.5 animate-spin" />
            ) : null}
          </Button>
        </PopoverTrigger>
        <PopoverContent
          wheelScroll
          className="w-72 max-w-(--radix-popover-content-available-width)"
          align="start"
        >
          <div className="popover-scroll-content scrollbar-sleek p-1">
            {error ? (
              <div className="px-2 py-2 text-xs text-destructive">{error}</div>
            ) : !loading && assignees.length === 0 ? (
              <div className="px-2 py-2 text-xs text-muted-foreground">
                {t('auto.components.TaskPage.edf4bc4135', 'No assignable users.')}
              </div>
            ) : (
              assignees.map((assignee) => {
                const selected = selectedLogins.has(assignee.login.toLowerCase())
                return (
                  <button
                    key={assignee.login}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => toggleAssignee(assignee)}
                    className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-xs hover:bg-accent"
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        'flex size-3.5 shrink-0 items-center justify-center rounded-sm border',
                        selected
                          ? 'border-primary bg-primary text-primary-foreground'
                          : 'border-input'
                      )}
                    >
                      {selected ? <Check className="size-2.5" /> : null}
                    </span>
                    <span aria-hidden="true">
                      <GitHubAssigneeAvatar assignee={assignee} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{assignee.login}</span>
                      {assignee.name ? (
                        <span className="block truncate text-2xs text-muted-foreground">
                          {assignee.name}
                        </span>
                      ) : null}
                    </span>
                  </button>
                )
              })
            )}
          </div>
        </PopoverContent>
      </Popover>
    </div>
  )
}
