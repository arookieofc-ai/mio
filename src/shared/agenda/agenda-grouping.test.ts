import { describe, expect, it } from 'vitest'
import {
  classifyAgendaBucket,
  computeSnoozeUntilIso,
  dedupeAgendaItems,
  normalizeMilestoneDueDate,
  partitionAgendaTodoItems,
  pruneExpiredSnoozes
} from './agenda-grouping'
import { buildAgendaTimelineDays } from './agenda-timeline'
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

  it('deduplicates same-URL GitHub notification and review PR while preserving milestone and due date', () => {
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
      dueAt: '2026-12-23',
      milestone: { title: 'v1.5', dueOn: '2026-12-23T08:00:00Z' },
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
    expect(deduped[0]!.dueAt).toBe('2026-12-23')
    expect(deduped[0]!.milestone?.title).toBe('v1.5')
    expect(deduped[0]!.updatedAt).toBe('2026-12-21T09:00:00.000Z')
    if (deduped[0]!.meta.provider === 'github') {
      expect(deduped[0]!.meta.repoId).toBe('r1')
      expect(deduped[0]!.meta.notification?.id).toBe('1')
      expect(deduped[0]!.meta.unread).toBe(true)
    }
  })

  it('normalizes milestone ISO timestamps and classifies overdue, today, this_week, later, and no_date', () => {
    expect(normalizeMilestoneDueDate('2026-12-24T08:00:00Z')).toBe('2026-12-24')
    expect(normalizeMilestoneDueDate('2026-12-24')).toBe('2026-12-24')
    expect(normalizeMilestoneDueDate(null)).toBeNull()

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
        makeItem({ id: 'this-week', source: 'github', kind: 'issue', dueAt: '2026-12-27' }),
        now
      )
    ).toBe('this_week')
    expect(
      classifyAgendaBucket(
        makeItem({ id: 'next-month', source: 'github', kind: 'pr', dueAt: '2027-01-10' }),
        now
      )
    ).toBe('later')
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
      makeItem({ id: 'd', source: 'local', kind: 'local_task', completed: true }),
      makeItem({ id: 'e', source: 'github', kind: 'pr', dueAt: '2026-12-24' })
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
    expect(partitioned.this_week.map((i) => i.id)).toEqual(['e'])
    expect(partitioned.snoozed.map((i) => i.id)).toEqual(['b'])
    expect(partitioned.no_date.map((i) => i.id)).toEqual(['c'])
    expect(partitioned.completed.map((i) => i.id)).toEqual(['d'])
  })

  it('builds a unified timeline across calendar events and milestone-dated issues/PRs filtered by range', () => {
    const items = [
      makeItem({
        id: 'gh-overdue',
        source: 'github',
        kind: 'issue',
        dueAt: '2026-12-19',
        milestone: { title: 'v1.4' }
      }),
      makeItem({
        id: 'e-today',
        source: 'calendar',
        kind: 'event',
        startAt: new Date(2026, 11, 21, 14, 0, 0).toISOString(),
        allDay: false
      }),
      makeItem({
        id: 'gh-today-pr',
        source: 'github',
        kind: 'pr',
        dueAt: '2026-12-21',
        milestone: { title: 'Sprint 12' }
      }),
      makeItem({
        id: 'gl-week-mr',
        source: 'gitlab',
        kind: 'mr',
        dueAt: '2026-12-25',
        milestone: { title: 'Q4 Release' }
      }),
      makeItem({
        id: 'gh-next-month',
        source: 'github',
        kind: 'issue',
        dueAt: '2027-01-15',
        milestone: { title: 'v2.0' }
      })
    ]

    const weekGroups = buildAgendaTimelineDays({ items, now, range: 'week', snoozeUntilById: {} })
    expect(weekGroups.map((g) => g.dayKey)).toEqual(['overdue', '2026-12-21', '2026-12-25'])
    expect(weekGroups[0]!.isOverdue).toBe(true)
    expect(weekGroups[1]!.items.map((i) => i.id)).toEqual(['e-today', 'gh-today-pr'])

    const todayGroups = buildAgendaTimelineDays({ items, now, range: 'today', snoozeUntilById: {} })
    expect(todayGroups.map((g) => g.dayKey)).toEqual(['overdue', '2026-12-21'])

    const allGroups = buildAgendaTimelineDays({ items, now, range: 'all', snoozeUntilById: {} })
    expect(allGroups.map((g) => g.dayKey)).toEqual([
      'overdue',
      '2026-12-21',
      '2026-12-25',
      '2027-01-15'
    ])
  })
})
