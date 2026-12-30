import React, { useEffect, useRef, useState } from 'react'
import { FolderGit2 } from 'lucide-react'
import { toast } from 'sonner'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { useTranslate } from '@/i18n/use-translate'
import type { AgendaItem, AgendaLocalPriority } from '../../../../shared/agenda/agenda-types'
import type { Repo } from '../../../../shared/repository/repo-types'
import {
  completeAgendaItem,
  openAgendaItemInWorkspace,
  removeLocalAgendaTodo
} from './agenda-item-actions'
import { updateLocalTodo } from './storage/agenda-local-todo-store'

export function AgendaLocalTodoDetailDialog({
  item,
  repos,
  onClose,
  returnFocusRef,
  fallbackFocusRef
}: {
  item: AgendaItem | null
  repos: readonly Repo[]
  onClose: (focusTarget?: 'trigger' | 'fallback' | 'none') => void
  returnFocusRef: React.RefObject<HTMLElement | null>
  fallbackFocusRef?: React.RefObject<HTMLElement | null>
}): React.JSX.Element | null {
  const t = useTranslate()
  const titleInputRef = useRef<HTMLInputElement | null>(null)
  const [title, setTitle] = useState('')
  const [notes, setNotes] = useState('')
  const [dueDate, setDueDate] = useState('')
  const [priority, setPriority] = useState<AgendaLocalPriority>('medium')
  const closingRef = useRef(false)

  useEffect(() => {
    if (!item || item.meta.provider !== 'local') {
      return
    }
    closingRef.current = false
    setTitle(item.title)
    setNotes(item.meta.notes ?? item.subtitle ?? '')
    setDueDate(item.dueAt ?? '')
    setPriority(item.meta.priority)
  }, [item])

  const handleClose = (focusTarget: 'trigger' | 'fallback' | 'none' = 'trigger'): void => {
    if (closingRef.current) {
      return
    }
    closingRef.current = true
    const trigger = focusTarget === 'trigger' ? returnFocusRef.current : null
    onClose(focusTarget)
    if (focusTarget === 'none') {
      return
    }
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        const target = trigger && document.contains(trigger) ? trigger : fallbackFocusRef?.current
        target?.focus()
      })
    })
  }

  if (!item || item.meta.provider !== 'local') {
    return null
  }

  const localId = item.meta.localId

  const handleSave = (): void => {
    const trimmedTitle = title.trim()
    if (!trimmedTitle) {
      return
    }
    const persisted = updateLocalTodo(localId, {
      title: trimmedTitle,
      notes,
      dueDate: dueDate || null,
      priority
    })
    if (!persisted) {
      toast.error(t('agenda.localTodo.saveFailed', 'Could not save this todo. Try again.'))
      return
    }
    handleClose()
  }

  const handleComplete = async (): Promise<void> => {
    const completed = await completeAgendaItem({ item, repos, onRemoteRemoved: () => {} })
    if (completed) {
      handleClose('fallback')
    }
  }

  const handleDelete = (): void => {
    if (removeLocalAgendaTodo(localId)) {
      handleClose('fallback')
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && handleClose()}>
      <DialogContent
        size="form"
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          titleInputRef.current?.focus()
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault()
        }}
      >
        <DialogHeader>
          <DialogTitle>{t('agenda.localTodo.editTitle', 'Edit local todo')}</DialogTitle>
          <DialogDescription>
            {t('agenda.localTodo.editDescription', 'Update the todo details.')}
          </DialogDescription>
        </DialogHeader>

        <form
          id="agenda-local-todo-form"
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault()
            handleSave()
          }}
        >
          <div className="grid gap-1.5">
            <Label htmlFor="agenda-local-todo-title">
              {t('agenda.localTodo.titleLabel', 'Title')}
            </Label>
            <Input
              id="agenda-local-todo-title"
              ref={titleInputRef}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              onKeyDown={(event) => {
                const composing = event.nativeEvent.isComposing || event.keyCode === 229
                if (event.key === 'Enter' && !composing) {
                  event.preventDefault()
                  handleSave()
                }
              }}
            />
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="agenda-local-todo-notes">
              {t('agenda.localTodo.notesLabel', 'Notes')}
            </Label>
            <Textarea
              id="agenda-local-todo-notes"
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              rows={4}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="agenda-local-todo-due-date">
                {t('agenda.localTodo.dueDateLabel', 'Due date')}
              </Label>
              <Input
                id="agenda-local-todo-due-date"
                type="date"
                value={dueDate}
                onChange={(event) => setDueDate(event.target.value)}
              />
            </div>

            <div className="grid gap-1.5">
              <Label htmlFor="agenda-local-todo-priority">
                {t('agenda.localTodo.priorityLabel', 'Priority')}
              </Label>
              <Select
                value={priority}
                onValueChange={(value) => {
                  if (value === 'low' || value === 'medium' || value === 'high') {
                    setPriority(value)
                  }
                }}
              >
                <SelectTrigger
                  id="agenda-local-todo-priority"
                  aria-label={t('agenda.localTodo.priorityLabel', 'Priority')}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="low">{t('agenda.priority.low', 'Low')}</SelectItem>
                  <SelectItem value="medium">{t('agenda.priority.medium', 'Medium')}</SelectItem>
                  <SelectItem value="high">{t('agenda.priority.high', 'High')}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </form>

        <DialogFooter className="flex-row flex-wrap justify-between">
          <div className="flex items-center gap-2">
            <Button type="button" variant="destructive" onClick={handleDelete}>
              {t('common.delete', 'Delete')}
            </Button>
            <Button type="button" variant="outline" onClick={() => void handleComplete()}>
              {item.completed
                ? t('agenda.action.markIncomplete', 'Mark as incomplete')
                : t('agenda.action.markDone', 'Mark as done')}
            </Button>
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                handleClose('none')
                openAgendaItemInWorkspace(item, repos)
              }}
            >
              <FolderGit2 className="size-3.5" />
              {t('agenda.action.createWorkspace', 'Create workspace')}
            </Button>
            <Button type="button" variant="ghost" onClick={() => handleClose()}>
              {t('common.cancel', 'Cancel')}
            </Button>
            <Button type="submit" form="agenda-local-todo-form" disabled={!title.trim()}>
              {t('common.save', 'Save')}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
