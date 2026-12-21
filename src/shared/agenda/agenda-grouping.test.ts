import { describe, expect, it } from 'vitest'
import {
  classifyAgendaBucket,
  computeSnoozeUntilIso,
  dedupeAgendaItems,
  groupCalendarEventsByDay,
  partitionAgendaTodoItems,
  pruneExpiredSnoozes
} from './agenda-grouping'
import type { AgendaItem } from './agenda-types'

function makeItem(
  overrides: Partial<AgendaItem> & Pick<AgendaItem, 'id' | 'source' | 'kind'>
): AgendaItem {
  const defaultMeta =
    overrides.source === 'github'
      ? ({ provider: 'github', repoLabel: 'org/repo' } as const)
      : overrides.source === 'gitlab'
        ? ({ provider: 'gitlab', projectLabel: 'group/proj' } as const)
        : overrides.source === 'calendar'
          ? ({
              provider: 'calendar',
              account: 'me@example.com',
              calendarName: 'Primary',
              eventRef: 'calendar:primary:event:1',
              attendeesCount: 2,
              recurring: false
            } as const)
          : ({ provider: 'local', localId: overrides.id, priority: 'medium' } as const)

  return {
    title: overrides.id,
    updatedAt: '2026-12-21T08:00:00.000Z',
    meta: defaultMeta,
    ...overrides
  }
}

describe('agenda-grouping invariants', () => {
  const now = new Date(2026, 11, 21, 10, 30, 0) // Local 2026-12-21 10:30

  it('deduplicates same-URL GitHub notification and review PR into one rich review item', () => {
    const notification = makeItem({
      id: 'gh-notif:1',
      source: 'github',
      kind: 'notification',
      url: 'https://github.com/Org/Repo/pull/42/',
      updatedAt: '2026-12-21T09:00:00.000Z',
      meta: {
        provider: 'github',
        repoLabel: 'Org/Repo',
        unread: true,
        reason: 'review_requested',
        notification: {
          id: '1',
          unread: true,
          reason: 'review_requested',
          updatedAt: '2026-12-21T09:00:00.000Z',
          lastReadAt: null,
          subject: {
            title: 'Fix sync race',
            type: 'PullRequest',
            apiUrl: null,
            latestCommentApiUrl: null,
            htmlUrl: 'https://github.com/Org/Repo/pull/42',
            number: 42
          },
          repository: {
            owner: 'Org',
            name: 'Repo',
            fullName: 'Org/Repo',
            private: false,
            htmlUrl: 'https://github.com/Org/Repo',
            ownerAvatarUrl: null
          }
        }
      }
    })
    const reviewPr = makeItem({
      id: 'gh:r1:pr:42',
      source: 'github',
      kind: 'review',
      title: 'Fix sync race',
      url: 'https://github.com/org/repo/pull/42',
      urgent: true,
      updatedAt: '2026-12-21T08:00:00.000Z',
      meta: {
        provider: 'github',
        repoId: 'r1',
        repoLabel: 'org/repo',
        number: 42
      }
    })

    const deduped = dedupeAgendaItems([notification, reviewPr])
    expect(deduped).toHaveLength(1)
    expect(deduped[0]!.kind).toBe('review')
    expect(deduped[0]!.updatedAt).toBe('2026-12-21T09:00:00.000Z')
    expect(deduped[0]!.meta.provider).toBe('github')
    if (deduped[0]!.meta.provider === 'github') {
      expect(deduped[0]!.meta.repoId).toBe('r1')
      expect(deduped[0]!.meta.notification?.id).toBe('1')
      expect(deduped[0]!.meta.unread).toBe(true)
    }
  })

  it('classifies local YYYY-MM-DD dates into overdue, today, upcoming and actionable undated items into today', () => {
    expect(
      classifyAgendaBucket(
        makeItem({ id: 'past', source: 'local', kind: 'local_task', dueAt: '2026-12-20' }),
        now
      )
    ).toBe('overdue')
    expect(
      classifyAgendaBucket(
        makeItem({ id: 'due-today', source: 'local', kind: 'local_task', dueAt: '2026-12-21' }),
        now
      )
    ).toBe('today')
    expect(
      classifyAgendaBucket(
        makeItem({ id: 'future', source: 'local', kind: 'local_task', dueAt: '2026-12-24' }),
        now
      )
    ).toBe('upcoming')
    expect(
      classifyAgendaBucket(makeItem({ id: 'review', source: 'github', kind: 'review' }), now)
    ).toBe('today')
    expect(
      classifyAgendaBucket(makeItem({ id: 'issue', source: 'github', kind: 'issue' }), now)
    ).toBe('no_date')
  })

  it('partitions active, snoozed, and completed todos and expires elapsed snoozes', () => {
    const items = [
      makeItem({ id: 'a', source: 'local', kind: 'local_task', dueAt: '2026-12-20' }),
      makeItem({ id: 'b', source: 'gitlab', kind: 'todo' }),
      makeItem({ id: 'c', source: 'github', kind: 'issue' }),
      makeItem({ id: 'd', source: 'local', kind: 'local_task', completed: true })
    ]
    const snoozeUntilById = {
      b: computeSnoozeUntilIso('tomorrow', now),
      c: new Date(now.getTime() - 1000).toISOString()
    }

    const pruned = pruneExpiredSnoozes(snoozeUntilById, now.getTime())
    expect(Object.keys(pruned)).toEqual(['b'])

    const partitioned = partitionAgendaTodoItems(items, {
      now,
      snoozeUntilById,
      sourceFilter: null,
      searchQuery: ''
    })
    expect(partitioned.overdue.map((i) => i.id)).toEqual(['a'])
    expect(partitioned.snoozed.map((i) => i.id)).toEqual(['b'])
    expect(partitioned.no_date.map((i) => i.id)).toEqual(['c'])
    expect(partitioned.completed.map((i) => i.id)).toEqual(['d'])
  })

  it('groups calendar events by local day with all-day events before timed events', () => {
    const events = [
      makeItem({
        id: 'e-timed',
        source: 'calendar',
        kind: 'event',
        startAt: new Date(2026, 11, 21, 14, 0, 0).toISOString(),
        allDay: false
      }),
      makeItem({
        id: 'e-allday',
        source: 'calendar',
        kind: 'event',
        startAt: '2026-12-21',
        allDay: true
      }),
      makeItem({
        id: 'e-tomorrow',
        source: 'calendar',
        kind: 'event',
        startAt: new Date(2026, 11, 22, 9, 0, 0).toISOString(),
        allDay: false
      })
    ]

    const groups = groupCalendarEventsByDay(events, now)
    expect(groups).toHaveLength(2)
    expect(groups[0]!.isToday).toBe(true)
    expect(groups[0]!.events.map((e) => e.id)).toEqual(['e-allday', 'e-timed'])
    expect(groups[1]!.isTomorrow).toBe(true)
    expect(groups[1]!.events.map((e) => e.id)).toEqual(['e-tomorrow'])
  })
})
