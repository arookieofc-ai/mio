import React from 'react'
import { ChevronDown, LoaderCircle } from 'lucide-react'
import { GitHubLabelChip, GitHubLabelColorDot } from '@/components/github/github-label-chip'
import type { RepoLabelsMetadataView } from '@/lib/work-items/github/useGitHubRepoMetadata'
import { Popover, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import { resolveGitHubLabelColor } from '../../../../../shared/github/work-items/label-colors'
import { GitHubLabelsSettingsLink } from './github-labels-settings-link'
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

type LabelsPickerProps = {
  localLabels: string[]
  labelColors?: Readonly<Record<string, string>>
  repoLabels: RepoLabelsMetadataView
  repositoryLabelsUrl: string | null
  isPending: boolean
  popoverOpen: boolean
  onPopoverOpenChange: (open: boolean) => void
  onToggle: (label: string) => void
}

function renderLabelsPicker(
  layout: 'sidebar' | 'column' | 'pill',
  localLabels: LabelsPickerProps['localLabels'],
  repoLabels: LabelsPickerProps['repoLabels'],
  colorFor: (name: string) => string | undefined,
  repositoryLabelsUrl: LabelsPickerProps['repositoryLabelsUrl'],
  onPopoverOpenChange: LabelsPickerProps['onPopoverOpenChange'],
  onToggle: LabelsPickerProps['onToggle']
): React.JSX.Element {
  const sidebar = layout === 'sidebar'
  return (
    <GHEditSectionMetadataPickerContent align={layout === 'pill' ? 'start' : 'end'}>
      {repoLabels.error ? (
        <div className="px-2 py-3 text-center text-[12px] text-destructive">{repoLabels.error}</div>
      ) : null}
      {!repoLabels.error ? (
        <div>
          {repoLabels.data.map((label) => {
            const selected = localLabels.includes(label)
            return (
              <button
                key={label}
                type="button"
                onClick={() => onToggle(label)}
                aria-pressed={sidebar ? selected : undefined}
                className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-[12px] hover:bg-accent"
              >
                <span
                  className={cn(
                    'flex size-3.5 shrink-0 items-center justify-center rounded-sm border',
                    selected ? 'border-primary bg-primary text-primary-foreground' : 'border-input'
                  )}
                >
                  {selected && checkIcon}
                </span>
                <GitHubLabelColorDot color={colorFor(label)} />
                <span className="min-w-0 wrap-anywhere text-left">{label}</span>
              </button>
            )
          })}
        </div>
      ) : null}
      <GitHubLabelsSettingsLink
        url={repositoryLabelsUrl}
        separated={!repoLabels.error && repoLabels.data.length > 0}
        onOpen={() => onPopoverOpenChange(false)}
      />
    </GHEditSectionMetadataPickerContent>
  )
}

export function GHEditSectionLabelsColumn({
  sidebar,
  localLabels,
  labelColors,
  repoLabels,
  repositoryLabelsUrl,
  isPending,
  popoverOpen,
  onPopoverOpenChange,
  onToggle
}: LabelsPickerProps & { sidebar: boolean }): React.JSX.Element {
  const t = useTranslate()
  const colorFor = (name: string): string | undefined =>
    resolveGitHubLabelColor(name, repoLabels.labelColors, labelColors)
  return (
    <section className="min-w-0">
      <GHEditSectionMetadataHeading
        title={t('auto.components.GitHubItemDialog.217e55d87c', 'Labels')}
        sidebar={sidebar}
      >
        <Popover open={popoverOpen} onOpenChange={onPopoverOpenChange}>
          <GHEditSectionMetadataEditTrigger
            label={t('auto.components.GitHubItemDialog.4ba0132f37', 'Edit labels')}
            sidebar={sidebar}
            isPending={isPending}
            disabled={isPending || repoLabels.loading}
          />
          {renderLabelsPicker(
            sidebar ? 'sidebar' : 'column',
            localLabels,
            repoLabels,
            colorFor,
            repositoryLabelsUrl,
            onPopoverOpenChange,
            onToggle
          )}
        </Popover>
      </GHEditSectionMetadataHeading>
      {localLabels.length === 0 ? (
        <div className="text-[12px] text-muted-foreground">
          {t('auto.components.GitHubItemDialog.886a64b081', 'None yet')}
        </div>
      ) : (
        <div className={cn('flex flex-wrap', sidebar ? 'mt-1 gap-1' : 'gap-1.5')}>
          {localLabels.map((name) => (
            <GitHubLabelChip
              key={name}
              name={name}
              color={colorFor(name)}
              className="max-w-full wrap-anywhere px-2 text-2xs"
            />
          ))}
        </div>
      )}
    </section>
  )
}

export function GHEditSectionLabelsPill({
  localLabels,
  labelColors,
  repoLabels,
  repositoryLabelsUrl,
  isPending,
  popoverOpen,
  onPopoverOpenChange,
  onToggle
}: LabelsPickerProps): React.JSX.Element {
  const t = useTranslate()
  const colorFor = (name: string): string | undefined =>
    resolveGitHubLabelColor(name, repoLabels.labelColors, labelColors)
  return (
    <Popover open={popoverOpen} onOpenChange={onPopoverOpenChange}>
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={isPending || repoLabels.loading}
          className="group/labels inline-flex items-center gap-1 rounded-full border border-border/30 bg-muted/20 px-2 py-0.5 text-[11px] transition hover:brightness-125 hover:ring-1 hover:ring-white/10 disabled:opacity-50"
        >
          {localLabels.length === 0 ? (
            <span className="text-muted-foreground">
              {t('auto.components.GitHubItemDialog.f41ec96c13', '+ Label')}
            </span>
          ) : (
            localLabels.map((name) => (
              <span key={name} className="inline-flex items-center gap-1 text-3xs text-foreground">
                <GitHubLabelColorDot color={colorFor(name)} />
                {name}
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
      {renderLabelsPicker(
        'pill',
        localLabels,
        repoLabels,
        colorFor,
        repositoryLabelsUrl,
        onPopoverOpenChange,
        onToggle
      )}
    </Popover>
  )
}
