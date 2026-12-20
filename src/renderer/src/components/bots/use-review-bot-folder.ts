import { useEffect, useRef } from 'react'
import { toast } from 'sonner'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { useAppStateView, type AppStateView } from '@/store/retained-views/app-state-view'
import { useAppStore } from '@/store'
import type { FolderReview } from './bot-folder-attention'

export function useReviewFolder(onOpen: () => void) {
  const view = useAppStateView()
  const t = useTranslate()
  const active = useRef<AbortController | null>(null)
  const last = useRef<string | null>(null)
  useEffect(() => () => active.current?.abort(), [])
  return async (review: FolderReview) => {
    active.current?.abort()
    const request = new AbortController()
    active.current = request
    const key = await reviewDecisions(review, view, onOpen, t, request, last.current)
    if (active.current !== request) {
      return
    }
    active.current = null
    if (key !== undefined) {
      last.current = key
    }
  }
}

function viewActivity(): void {
  const { setRightSidebarTab, setRightSidebarOpen } = useAppStore.getState()
  setRightSidebarTab('bot-activity')
  setRightSidebarOpen(true)
}

async function reviewDecisions(
  review: FolderReview,
  view: AppStateView,
  onOpen: () => void,
  t: Translate,
  request: AbortController,
  last: string | null
): Promise<string | null | undefined> {
  const { signal } = request
  const cancel = (): void => request.abort()
  window.addEventListener('pointerdown', cancel, { capture: true, signal })
  window.addEventListener('keydown', cancel, { capture: true, signal })
  try {
    const { folderDecisions } = await import('./review-bot-folder')
    if (signal.aborted) {
      return
    }
    const { decisions, incomplete } = await folderDecisions(review, onOpen, view, signal)
    if (signal.aborted) {
      return
    }
    const previous = decisions.findIndex((d) => d.key === last)
    const next = decisions[previous + 1] ?? decisions[0]
    const opened = await next?.open()
    if (signal.aborted) {
      return
    }
    if (incomplete || !next || !opened || next === decisions.at(-1)) {
      toast.info(
        incomplete
          ? t('bots.folders.incomplete', 'Some pending decisions could not be loaded.')
          : next && !opened
            ? t('bots.folders.openFailed', 'Could not open this decision.')
            : next
              ? t('bots.folders.last', 'Last decision in this folder')
              : t('bots.folders.unavailable', 'No pending decisions available.'),
        {
          action: {
            label: t('bots.folders.activity', 'View activity'),
            onClick: viewActivity
          }
        }
      )
    }
    if ((next && !opened) || (!next && incomplete)) {
      return undefined
    }
    return next?.key ?? null
  } catch {
    if (!signal.aborted) {
      toast.error(t('bots.folders.loadFailed', 'Could not load pending decisions.'))
    }
    return undefined
  } finally {
    request.abort()
  }
}
