import { defineFixture } from '../../component-fixtures/component-fixture'
import AgendaPage from './AgendaPage'

const now = new Date()
const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)
const yesterdayIso = `${yesterday.getFullYear()}-${String(yesterday.getMonth() + 1).padStart(2, '0')}-${String(yesterday.getDate()).padStart(2, '0')}`
const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
const tomorrowIso = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, '0')}-${String(tomorrow.getDate()).padStart(2, '0')}`

function agendaFixture(width: number, height: number) {
  return defineFixture({
    width,
    store: {
      activeView: 'agenda',
      repos: [
        {
          id: 'repo-gh',
          displayName: 'arookieofc-ai/mio',
          path: '/workspace/mio',
          badgeColor: '#6366f1',
          kind: 'git',
          addedAt: Date.now()
        }
      ]
    },
    setup: () => {
      window.localStorage.setItem(
        'mio.agenda.localTodos.v1',
        JSON.stringify([
          {
            id: 'local-1',
            title: 'Finalize Q4 release checklist & sign-off notes',
            notes: 'Confirm Windows & macOS installer checksums',
            dueDate: yesterdayIso,
            priority: 'high',
            completed: false,
            createdAt: now.toISOString(),
            updatedAt: now.toISOString()
          },
          {
            id: 'local-2',
            title: 'Prepare sprint demo slides for unified agenda panel',
            dueDate: todayIso,
            priority: 'medium',
            completed: false,
            createdAt: now.toISOString(),
            updatedAt: now.toISOString()
          },
          {
            id: 'local-3',
            title: 'Review dependency security audit report',
            dueDate: tomorrowIso,
            priority: 'low',
            completed: false,
            createdAt: now.toISOString(),
            updatedAt: now.toISOString()
          }
        ])
      )
      window.api.gh.getNotifications = async () => ({
        ok: true,
        host: 'github.com',
        hasMore: false,
        notifications: [
          {
            id: 'notif-1',
            unread: true,
            reason: 'review_requested',
            updatedAt: now.toISOString(),
            lastReadAt: null,
            subject: {
              title: 'feat(sync): add visibility-aware calendar polling',
              type: 'PullRequest',
              apiUrl: null,
              latestCommentApiUrl: null,
              htmlUrl: 'https://github.com/arookieofc-ai/mio/pull/412',
              number: 412
            },
            repository: {
              owner: 'arookieofc-ai',
              name: 'mio',
              fullName: 'arookieofc-ai/mio',
              private: false,
              htmlUrl: 'https://github.com/arookieofc-ai/mio',
              ownerAvatarUrl: null
            }
          }
        ]
      })
      window.api.gh.listWorkItems = async ({ query }) => {
        if (query?.includes('assignee:@me')) {
          return {
            items: [
              {
                id: 'gh-issue-389',
                type: 'issue',
                number: 389,
                title: 'Investigate SSH reconnect latency on Windows named pipes',
                state: 'open',
                url: 'https://github.com/arookieofc-ai/mio/issues/389',
                labels: ['bug'],
                milestone: { title: 'v1.5 Milestone', dueOn: `${tomorrowIso}T08:00:00Z` },
                updatedAt: now.toISOString(),
                author: 'alice'
              }
            ],
            sources: { issues: null, prs: null }
          }
        }
        return { items: [], sources: { issues: null, prs: null } }
      }
    },
    render: () => (
      <div style={{ width, height }} className="flex overflow-hidden bg-background">
        <AgendaPage />
      </div>
    )
  })
}

export const desktop = agendaFixture(1120, 720)
export const narrow = agendaFixture(540, 720)
