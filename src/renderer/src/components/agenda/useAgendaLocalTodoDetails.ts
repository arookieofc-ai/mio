import { useCallback, useRef, useState } from 'react'
import type { AgendaItem } from '../../../../shared/agenda/agenda-types'

export function useAgendaLocalTodoDetails() {
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const fallbackRef = useRef<HTMLInputElement | null>(null)
  const scheduleFallbackRef = useRef<HTMLButtonElement | null>(null)
  const [item, setItem] = useState<AgendaItem | null>(null)

  const open = useCallback((nextItem: AgendaItem, trigger: HTMLButtonElement) => {
    triggerRef.current = trigger
    setItem(nextItem)
  }, [])

  const close = useCallback(() => {
    setItem(null)
  }, [])

  return { item, triggerRef, fallbackRef, scheduleFallbackRef, open, close }
}
