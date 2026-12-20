import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { RailPageFilterButton } from '@/components/rail-page/RailPageToolbar'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import {
  useRepoLabelsBySlug,
  useRepoAssigneesBySlug
} from '@/lib/work-items/github/useGitHubSlugMetadata'
import {
  buildLabelPickerOptions,
  focusPickerSearch,
  handlePickerDrillInKeyDown,
  type PickerOption
} from '@/components/github/PRFilterPickers'
import { filterAuthorsValue, filterLabelsValue } from '@/components/github/pr-filter-value-summary'
import {
  buildSectionRows,
  filterDraftLabel,
  filterStateLabel,
  SectionMenu,
  SectionPicker,
  type PRFilterChange,
  type SectionKey
} from '@/components/github/PRFilterSections'
import { PRFilterValueMenu } from '@/components/github/PRFilterValueMenu'
import { PRFilterDirectMenus } from '@/components/github/PRFilterDirectMenus'
import type { GitHubAssignableUser } from '../../../../shared/github/pull-requests/pull-request-types'
import type { GitHubRepositoryIdentity as GitHubOwnerRepo } from '../../../../shared/github/repositories/repository-identity'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { TaskViewPresetId } from '../../../../shared/ui-chrome/ui-chrome-types'
import type { ParsedTaskQuery } from '../../../../shared/work-items/task-query'
import { useTranslate, type Translate } from '@/i18n/use-translate'

type Props = {
  parsed: ParsedTaskQuery
  defaultFilters: ParsedTaskQuery
  activeCount: number
  presets?: React.ReactNode
  kind: 'prs' | 'issues'
  authorLogins: string[]
  // Scope metadata to the first selected repo; one popover cannot enumerate every repo’s labels and users.
  primarySlug: GitHubOwnerRepo | null
  /** Host that owns the repo the primary slug came from. */
  ownerTarget?: RuntimeClientTarget | null
  onChange: (change: PRFilterChange) => void
  onSetDefaultPreset?: (preset: TaskViewPresetId) => void
}

export type { PRFilterChange } from '@/components/github/PRFilterSections'

type FilterMenu = 'filters' | SectionKey

function userOptions(users: GitHubAssignableUser[]): PickerOption[] {
  return users.map((u) => ({ key: u.login, primary: u.login, secondary: u.name ?? undefined }))
}

function ActivePill({
  label,
  value,
  onClear
}: {
  label: string
  value: string
  onClear: () => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <span className="inline-flex h-6 items-center gap-1 rounded-full border border-border/60 bg-muted/50 pl-2 pr-1 text-2xs text-foreground">
      <span className="text-muted-foreground">{label}:</span>
      <span className="max-w-[160px] truncate font-medium">{value}</span>
      <button
        type="button"
        aria-label={t(
          'auto.components.github.PRFilterDropdowns.8a2ffbf9b3',
          'Remove {{value0}} filter',
          { value0: label }
        )}
        onClick={onClear}
        className="rounded-full p-0.5 text-muted-foreground transition hover:bg-muted hover:text-foreground"
      >
        <X className="size-3" />
      </button>
    </span>
  )
}

export default function PRFilterDropdowns({
  parsed,
  defaultFilters,
  activeCount,
  presets,
  kind,
  authorLogins,
  primarySlug,
  ownerTarget,
  onChange,
  onSetDefaultPreset
}: Props): React.JSX.Element {
  const t = useTranslate()
  const [openMenu, setOpenMenu] = useState<FilterMenu | null>(null)
  const [drillIn, setDrillIn] = useState<{ section: SectionKey; open: boolean } | null>(null)
  const popoverOpen = openMenu === 'filters'
  const openSection = popoverOpen && drillIn?.open ? drillIn.section : null
  const focusSection = drillIn?.open === false ? drillIn.section : null
  const filtersTriggerRef = useRef<HTMLButtonElement>(null)
  const drillInRef = useRef<HTMLDivElement>(null)
  // Each author pick reloads the list, so keep the authors visible at open as candidates.
  const [authorLoginsAtOpen, setAuthorLoginsAtOpen] = useState<string[]>([])

  useEffect(() => {
    if (openSection === null) {
      return
    }
    const frame = requestAnimationFrame(() => {
      focusPickerSearch(drillInRef.current)
    })
    return () => cancelAnimationFrame(frame)
  }, [openSection])

  const owner = primarySlug?.owner ?? null
  const repo = primarySlug?.repo ?? null
  const loadLabels = popoverOpen || openMenu === 'label'
  const loadUsers = popoverOpen || openMenu === 'assignee' || openMenu === 'reviewer'
  const hasLabelMetadata = loadLabels && primarySlug !== null
  const hasUserMetadata = loadUsers && primarySlug !== null
  const labelsState = useRepoLabelsBySlug(
    loadLabels ? owner : null,
    loadLabels ? repo : null,
    ownerTarget,
    primarySlug?.host
  )
  const assigneesState = useRepoAssigneesBySlug(
    loadUsers ? owner : null,
    loadUsers ? repo : null,
    undefined,
    ownerTarget,
    primarySlug?.host
  )

  const meLabel = t('auto.components.github.PRFilterDropdowns.currentUser', 'Current user')
  // Offer @me because GitHub resolves it server-side to the authenticated user.
  const userOpts = useMemo<PickerOption[]>(
    () => [
      { key: '@me', primary: '@me', secondary: meLabel },
      ...userOptions(hasUserMetadata ? assigneesState.data : [])
    ],
    [assigneesState.data, hasUserMetadata, meLabel]
  )
  const authorOpts = useMemo<PickerOption[]>(() => {
    const options = new Map<string, PickerOption>()
    options.set('@me', {
      key: '@me',
      primary: '@me',
      secondary: meLabel
    })
    // Use visible authors because assignable-user metadata excludes outside contributors.
    for (const login of [...authorLoginsAtOpen, ...authorLogins]) {
      options.set(login.toLowerCase(), { key: login, primary: login })
    }
    // Key options by the query's casing so the picker's selection matches them.
    for (const author of parsed.authors) {
      const lower = author.toLowerCase()
      options.set(lower, { ...(options.get(lower) ?? { primary: author }), key: author })
    }
    return [...options.values()]
  }, [authorLoginsAtOpen, authorLogins, meLabel, parsed.authors])
  const labelOpts = useMemo<PickerOption[]>(
    () =>
      buildLabelPickerOptions(
        Array.from(new Set([...(hasLabelMetadata ? labelsState.data : []), ...parsed.labels])),
        labelsState.labelColors
      ),
    [hasLabelMetadata, labelsState.data, labelsState.labelColors, parsed.labels]
  )

  const reviewer = getReviewer(parsed)
  const reviewerActive = reviewer?.login ?? null
  const reviewerKind = reviewer?.kind ?? 'requested'
  const handleBack = (): void => {
    setDrillIn((current) => current && { ...current, open: false })
  }

  const handleOpenChange = useCallback(
    (menu: FilterMenu, next: boolean): void => {
      if (next) {
        if (menu === 'filters' || menu === 'author') {
          setAuthorLoginsAtOpen(authorLogins)
        }
        setDrillIn(null)
        setOpenMenu(menu)
      } else {
        setOpenMenu((current) => (current === menu ? null : current))
      }
    },
    [authorLogins]
  )

  const handlePickSection = (section: SectionKey): void => {
    setDrillIn({ section, open: true })
  }

  const clearAll =
    activeCount > 0
      ? () => {
          onChange({
            authors: defaultFilters.authors,
            assignee: defaultFilters.assignee,
            reviewer: getReviewer(defaultFilters),
            labels: defaultFilters.labels,
            state: defaultFilters.state ?? 'all',
            draft: defaultFilters.draft
          })
          handleOpenChange('filters', false)
        }
      : null

  const pickerProps = {
    parsed,
    authorOpts,
    userOpts,
    labelOpts,
    labelsLoading: hasLabelMetadata && labelsState.loading,
    labelsError: hasLabelMetadata ? labelsState.error : null,
    usersLoading: hasUserMetadata && assigneesState.loading,
    usersError: hasUserMetadata ? assigneesState.error : null
  }
  const sectionDetail =
    openSection !== null ? (
      <div ref={drillInRef} onKeyDown={kind === 'prs' ? handlePickerDrillInKeyDown : undefined}>
        <SectionPicker
          {...pickerProps}
          section={openSection}
          onBack={handleBack}
          onSelect={(change) => {
            onChange(change)
            handleBack()
          }}
        />
      </div>
    ) : null

  if (kind === 'prs') {
    return (
      <>
        <PRFilterDirectMenus
          rows={buildSectionRows(parsed, kind, reviewerActive, reviewerKind, t)}
          openSection={openMenu === 'filters' ? null : openMenu}
          hasRepository={primarySlug !== null}
          filtersTriggerRef={filtersTriggerRef}
          pickerProps={pickerProps}
          onOpenChange={handleOpenChange}
          onChange={onChange}
        />
        <DropdownMenu open={popoverOpen} onOpenChange={(next) => handleOpenChange('filters', next)}>
          <DropdownMenuTrigger asChild>
            <RailPageFilterButton ref={filtersTriggerRef} activeCount={activeCount} />
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            density="comfortable"
            variant={openSection ? 'picker' : 'default'}
            className="w-[300px] max-w-(--radix-dropdown-menu-content-available-width)"
          >
            {sectionDetail ?? (
              <PRFilterValueMenu
                parsed={parsed}
                reviewerActive={reviewerActive}
                reviewerKind={reviewerKind}
                focusSection={focusSection}
                onChange={onChange}
                onPick={handlePickSection}
                onClearAll={clearAll}
                onSetDefaultPreset={onSetDefaultPreset}
              />
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </>
    )
  }

  return (
    <Popover open={popoverOpen} onOpenChange={(next) => handleOpenChange('filters', next)}>
      <PopoverTrigger asChild>
        <RailPageFilterButton activeCount={activeCount} />
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 max-w-(--radix-popover-content-available-width)">
        {openSection === null ? (
          <>
            {presets}
            <SectionMenu
              parsed={parsed}
              kind={kind}
              reviewerActive={reviewerActive}
              reviewerKind={reviewerKind}
              focusSection={focusSection}
              onPick={handlePickSection}
              onClearAll={clearAll}
            />
          </>
        ) : (
          sectionDetail
        )}
      </PopoverContent>
    </Popover>
  )
}

type FilterPill = {
  key: string
  label: string
  value: string | null
  reset: PRFilterChange
}

function getReviewer(query: ParsedTaskQuery): PRFilterChange['reviewer'] {
  if (query.reviewedBy) {
    return { kind: 'reviewed-by', login: query.reviewedBy }
  }
  return query.reviewRequested ? { kind: 'requested', login: query.reviewRequested } : null
}

function sameValues(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((value) => right.includes(value))
}

export function getPRFilterPills(
  parsed: ParsedTaskQuery,
  base: ParsedTaskQuery,
  t: Translate
): FilterPill[] {
  const pills: FilterPill[] = []
  const state = parsed.state ?? 'all'
  const baseState = base.state ?? 'all'
  const reviewer = getReviewer(parsed)
  const baseReviewer = getReviewer(base)
  const stateLabel =
    state === 'all'
      ? t('auto.components.github.PRFilterDropdowns.anyState', 'Any')
      : filterStateLabel(state, t)
  if (state !== baseState || parsed.draft !== base.draft) {
    pills.push({
      key: 'status',
      label: t('auto.components.github.PRFilterDropdowns.13b3ac0a84', 'Status'),
      value: parsed.draft ? `${stateLabel} · ${filterDraftLabel(t)}` : stateLabel,
      reset: { state: baseState, draft: base.draft }
    })
  }
  if (!sameValues(parsed.authors, base.authors)) {
    pills.push({
      key: 'author',
      label: t('auto.components.github.PRFilterDropdowns.01f3f3d161', 'Author'),
      value: filterAuthorsValue(parsed.authors, t),
      reset: { authors: base.authors }
    })
  }
  if (!sameValues(parsed.labels, base.labels)) {
    pills.push({
      key: 'label',
      label: t('auto.components.github.PRFilterDropdowns.9d0f2eda6d', 'Label'),
      value: filterLabelsValue(parsed.labels, t),
      reset: { labels: base.labels }
    })
  }
  if (reviewer?.kind !== baseReviewer?.kind || reviewer?.login !== baseReviewer?.login) {
    pills.push({
      key: 'reviewer',
      label:
        (reviewer ?? baseReviewer)?.kind === 'reviewed-by'
          ? t('auto.components.github.PRFilterDropdowns.7f1ba66c3e', 'Reviewed by')
          : t('auto.components.github.PRFilterDropdowns.b27b7e526c', 'Review from'),
      value: reviewer?.login ?? null,
      reset: { reviewer: baseReviewer }
    })
  }
  if (parsed.assignee !== base.assignee) {
    pills.push({
      key: 'assignee',
      label: t('auto.components.github.PRFilterDropdowns.979be3cf6b', 'Assignee'),
      value: parsed.assignee,
      reset: { assignee: base.assignee }
    })
  }
  return pills
}

export function PRFilterPills({
  pills,
  onChange
}: {
  pills: readonly FilterPill[]
  onChange: Props['onChange']
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <div className="flex flex-wrap gap-1.5">
      {pills.map(({ key, label, value, reset }) => (
        <ActivePill
          key={key}
          label={label}
          value={value ?? t('auto.components.github.PRFilterDropdowns.anyState', 'Any')}
          onClear={() => onChange(reset)}
        />
      ))}
    </div>
  )
}
