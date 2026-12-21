import type { AgendaItem, AgendaSourceStatus } from '../../../../../shared/agenda/agenda-types'
import { startOfLocalDay } from '../../../../../shared/agenda/agenda-grouping'
import { errorMessage } from '../../../../../shared/errors/error-message'
import type { GoogleStatusView } from '../../../../../shared/google/google-connect-types'
import type {
  CalendarEventSummary,
  CalendarListView
} from '../../../../../shared/google/google-read-types'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'

const CALENDAR_LOOKAHEAD_DAYS = 7

function selfResponseStatus(
  event: CalendarEventSummary
): 'accepted' | 'declined' | 'tentative' | 'needsAction' | undefined {
  return event.attendees.find((attendee) => attendee.self)?.response
}

function calendarEventToAgendaItem(
  event: CalendarEventSummary,
  account: string,
  calendarName: string
): AgendaItem {
  const responseStatus = selfResponseStatus(event)
  return {
    id: `gcal:${account}:${event.ref}`,
    source: 'calendar',
    kind: 'event',
    title: event.title || '(No title)',
    subtitle: calendarName,
    url: event.meetUrl ?? undefined,
    secondaryUrl: event.meetUrl,
    startAt: event.start,
    endAt: event.end,
    allDay: event.allDay,
    updatedAt: event.start,
    meta: {
      provider: 'calendar',
      account,
      calendarName,
      eventRef: event.ref,
      location: event.location,
      meetUrl: event.meetUrl,
      attendeesCount: event.attendees.length,
      recurring: event.recurring,
      responseStatus
    }
  }
}

export async function syncAgendaCalendar(now = new Date()): Promise<{
  items: AgendaItem[]
  status: AgendaSourceStatus
}> {
  const target = { kind: 'local' as const }
  let googleStatus: GoogleStatusView
  try {
    googleStatus = await callRuntimeRpc<GoogleStatusView>(
      target,
      'google.status',
      {},
      {
        timeoutMs: 15_000
      }
    )
  } catch (err) {
    return {
      items: [],
      status: {
        source: 'calendar',
        status: 'error',
        itemCount: 0,
        lastSyncedAt: Date.now(),
        error: errorMessage(err)
      }
    }
  }

  const connectedAccounts = googleStatus.accounts.filter((acc) => {
    if (acc.status !== 'connected') {
      return false
    }
    const calService = acc.services.find((service) => service.service === 'calendar')
    return !calService || calService.state === 'ready'
  })

  if (connectedAccounts.length === 0) {
    return {
      items: [],
      status: {
        source: 'calendar',
        status: 'unconfigured',
        itemCount: 0,
        lastSyncedAt: Date.now(),
        detail: 'Connect Google in Settings to sync your calendar schedule.'
      }
    }
  }

  const windowStart = startOfLocalDay(now)
  const windowEnd = new Date(
    windowStart.getFullYear(),
    windowStart.getMonth(),
    windowStart.getDate() + CALENDAR_LOOKAHEAD_DAYS,
    23,
    59,
    59,
    999
  )
  const fromIso = windowStart.toISOString()
  const toIso = windowEnd.toISOString()

  const items: AgendaItem[] = []
  let firstError: string | null = null

  const settled = await Promise.allSettled(
    connectedAccounts.map((account) =>
      callRuntimeRpc<CalendarListView>(
        target,
        'google.calendar.list',
        { account: account.email, from: fromIso, to: toIso },
        { timeoutMs: 20_000 }
      )
    )
  )

  for (const outcome of settled) {
    if (outcome.status === 'fulfilled') {
      const view = outcome.value
      for (const event of view.events) {
        if (event.status === 'cancelled') {
          continue
        }
        items.push(calendarEventToAgendaItem(event, view.account, view.calendar.name))
      }
    } else if (!firstError) {
      firstError = errorMessage(outcome.reason)
    }
  }

  return {
    items,
    status: {
      source: 'calendar',
      status: items.length === 0 && firstError ? 'error' : 'ready',
      itemCount: items.length,
      lastSyncedAt: Date.now(),
      error: firstError
    }
  }
}
