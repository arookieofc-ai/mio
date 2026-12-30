import React, { useState } from 'react'
import { Calendar, Flag, Plus } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { useTranslate } from '@/i18n/use-translate'
import { formatLocalDateKey } from '../../../../shared/agenda/agenda-grouping'
import type { AgendaLocalPriority } from '../../../../shared/agenda/agenda-types'
import { addLocalTodo } from './storage/agenda-local-todo-store'

type DuePreset = 'today' | 'tomorrow' | 'none' | 'custom'

export function AgendaQuickAddBar({
  inputRef
}: {
  inputRef?: React.RefObject<HTMLInputElement | null>
}): React.JSX.Element {
  const t = useTranslate()
  const [title, setTitle] = useState('')
  const [duePreset, setDuePreset] = useState<DuePreset>('today')
  const [customDate, setCustomDate] = useState('')
  const [priority, setPriority] = useState<AgendaLocalPriority>('medium')

  const handleSubmit = (event: React.FormEvent): void => {
    event.preventDefault()
    const trimmed = title.trim()
    if (!trimmed) {
      return
    }
    const now = new Date()
    const resolvedDueDate =
      duePreset === 'today'
        ? formatLocalDateKey(now)
        : duePreset === 'tomorrow'
          ? formatLocalDateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1))
          : duePreset === 'custom'
            ? customDate || null
            : null
    const result = addLocalTodo({
      title: trimmed,
      dueDate: resolvedDueDate,
      priority
    })
    if (!result.persisted) {
      toast.error(t('agenda.toast.todoSaveFailed', 'Could not save this todo. Try again.'))
      return
    }
    setTitle('')
  }

  const dueLabel =
    duePreset === 'today'
      ? t('agenda.due.today', 'Today')
      : duePreset === 'tomorrow'
        ? t('agenda.due.tomorrow', 'Tomorrow')
        : duePreset === 'custom' && customDate
          ? customDate
          : t('agenda.due.none', 'No date')

  const priorityLabel =
    priority === 'high'
      ? t('agenda.priority.high', 'High')
      : priority === 'low'
        ? t('agenda.priority.low', 'Low')
        : t('agenda.priority.medium', 'Medium')

  return (
    <form
      onSubmit={handleSubmit}
      className="flex flex-wrap items-center gap-2 border-b border-border px-(--rail-page-gutter) py-2.5"
    >
      <div className="flex min-w-0 flex-1 items-center gap-2 rounded-md border border-border bg-input/40 px-2.5 py-1 focus-within:ring-1 focus-within:ring-ring">
        <Plus className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
        <input
          ref={inputRef}
          type="text"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder={t('agenda.quickAdd.placeholder', 'Add a local todo… (Press Enter)')}
          aria-label={t('agenda.quickAdd.label', 'Add a local todo')}
          className="h-6 min-w-0 flex-1 bg-transparent text-[13px] text-foreground placeholder:text-muted-foreground focus:outline-none"
        />
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button type="button" variant="outline" size="xs">
              <Calendar className="size-3.5 text-muted-foreground" />
              <span>{dueLabel}</span>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            <DropdownMenuItem onSelect={() => setDuePreset('today')}>
              {t('agenda.due.today', 'Today')}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setDuePreset('tomorrow')}>
              {t('agenda.due.tomorrow', 'Tomorrow')}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setDuePreset('none')}>
              {t('agenda.due.none', 'No date')}
            </DropdownMenuItem>
            <div className="border-t border-border px-2 py-1.5">
              <label className="mb-1 block text-2xs text-muted-foreground">
                {t('agenda.due.pickDate', 'Pick date')}
              </label>
              <input
                type="date"
                value={customDate}
                onChange={(event) => {
                  setCustomDate(event.target.value)
                  if (event.target.value) {
                    setDuePreset('custom')
                  }
                }}
                className="h-7 w-full rounded border border-border bg-background px-2 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
              />
            </div>
          </DropdownMenuContent>
        </DropdownMenu>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant={priority === 'high' ? 'destructive-chip' : 'outline'}
              size="xs"
              aria-label={t('agenda.priority.label', 'Priority')}
            >
              <Flag className="size-3" />
              <span>{priorityLabel}</span>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => setPriority('high')}>
              {t('agenda.priority.high', 'High')}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setPriority('medium')}>
              {t('agenda.priority.medium', 'Medium')}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setPriority('low')}>
              {t('agenda.priority.low', 'Low')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        <Button type="submit" size="xs" disabled={!title.trim()}>
          {t('agenda.quickAdd.submit', 'Add')}
        </Button>
      </div>
    </form>
  )
}
