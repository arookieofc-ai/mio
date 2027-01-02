// The pieces Settings › Skills rows share: a skill count, a row with nothing to open, a skill list
// and a folder line with Open folder.
import React, { useId, useState } from 'react'
import { Search } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { visibleWithOverflow } from '../../../../../shared/list-overflow'
import {
  matchesSearchWords,
  toSearchWords
} from '../../../../../shared/quick-open/composed-search-text'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { translate } from '@/i18n/i18n'
import { useTranslate } from '@/i18n/use-translate'
import {
  LOCAL_EXECUTION_HOST_ID,
  type ExecutionHostId
} from '../../../../../shared/execution-host/execution-host'

const SHOWN_SKILLS = 5

export function skillCount(count: number): string {
  return translate('settings.bots.skills.count', '{{count}} skills', {
    count,
    defaultValue_one: '{{count}} skill'
  })
}

/** A row that never opens: a project with nothing to list. */
export function PlainRow(props: {
  icon: React.ReactNode
  name: string
  description: string
  trailing: React.ReactNode
}): React.JSX.Element {
  return (
    <div className="flex items-center gap-3 px-4 py-3">
      <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted">
        {props.icon}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">{props.name}</p>
        <p className="text-xs text-muted-foreground">{props.description}</p>
      </div>
      {props.trailing}
    </div>
  )
}

/** `id` tells two skills of one name apart. */
export type ListedSkill = { id: string; name: string; description: string | null; label?: string }

export function SkillList({ skills }: { skills: readonly ListedSkill[] }): React.JSX.Element {
  const t = useTranslate()
  const listId = useId()
  const [all, setAll] = useState(false)
  const [query, setQuery] = useState('')
  const searchable = skills.length >= SHOWN_SKILLS * 2
  const words = searchable ? toSearchWords(query) : []
  const hasSearch = words.length > 0
  const matches = hasSearch
    ? skills.filter((skill) =>
        matchesSearchWords(
          [skill.name, skill.description, skill.label].join('\n').toLowerCase(),
          words
        )
      )
    : skills
  const { visible, hiddenCount: hidden } = visibleWithOverflow(matches, SHOWN_SKILLS)
  const label = t('settings.bots.skills.searchList', 'Search skills')
  return (
    <>
      {searchable ? (
        <div className="relative mb-2">
          <Search
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            type="search"
            density="compact"
            inset="leadingIcon"
            placeholder={label}
            aria-label={label}
            aria-controls={listId}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape' && query && !event.nativeEvent.isComposing) {
                event.preventDefault()
                event.stopPropagation()
                setQuery('')
              }
            }}
          />
        </div>
      ) : null}
      <ul id={listId} className="flex flex-col gap-0.5">
        {(all || hasSearch ? matches : visible).map((skill) => (
          <li key={skill.id} className="flex h-7 min-w-0 items-center gap-2 text-sm">
            <span className="shrink-0 font-mono text-xs">{skill.name}</span>
            {skill.label ? <Badge variant="referenceLabel">{skill.label}</Badge> : null}
            {skill.description ? (
              <span className="truncate text-xs text-muted-foreground">{skill.description}</span>
            ) : null}
          </li>
        ))}
      </ul>
      {matches.length === 0 && hasSearch ? (
        <p className="py-2 text-xs text-muted-foreground" role="status">
          {t('settings.bots.skills.noSkillsMatch', 'No matching skills')}
        </p>
      ) : null}
      {!hasSearch && hidden > 0 ? (
        <Button
          type="button"
          variant="ghost"
          size="xs"
          className="mt-1"
          aria-expanded={all}
          aria-controls={listId}
          onClick={() => setAll(!all)}
        >
          {all
            ? t('settings.bots.skills.showLess', 'Show less')
            : t('settings.bots.skills.showMore', 'Show {{count}} more', { count: hidden })}
        </Button>
      ) : null}
    </>
  )
}

/** The folder on the bot's host; only a folder on this computer opens here. */
export function FolderLine(props: {
  folder: string
  hostId: ExecutionHostId
  children?: React.ReactNode
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <div className="mt-3 flex items-center gap-2">
      <p className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground">
        {props.folder}
      </p>
      {props.hostId === LOCAL_EXECUTION_HOST_ID ? (
        <Button
          variant="ghost"
          size="xs"
          onClick={() => void window.api.shell.openPath(props.folder, LOCAL_EXECUTION_HOST_ID)}
        >
          {t('settings.bots.skills.openFolder', 'Open folder')}
        </Button>
      ) : null}
      {props.children}
    </div>
  )
}
