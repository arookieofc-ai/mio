import { defineFixture } from '../../../component-fixtures/component-fixture'
import { makeAttentionInboxFixtureItem } from './attention-inbox-fixture-item'
import { DashboardAttentionInbox } from './DashboardAttentionInbox'

const NOW = 1_780_000_000_000

const items = [
  makeAttentionInboxFixtureItem({
    id: 'local\u0000tab-a:leaf',
    paneKey: 'tab-a:leaf',
    source: 'dashboard',
    status: 'needs-you',
    title: 'Approve production schema migration',
    preview: 'Apply migration 20260412_webhook_idempotency.sql to the prod replica?',
    askSummary: 'Apply migration to production?',
    agentType: 'codex',
    repoName: 'orca',
    worktreeName: 'billing-webhooks',
    executionHostId: 'local',
    hostKind: 'local',
    workspaceKind: 'worktree',
    timestamp: NOW - 6 * 60_000,
    unseen: true
  }),
  makeAttentionInboxFixtureItem({
    id: 'ssh:box-a\u0000tab-b:leaf',
    paneKey: 'tab-b:leaf',
    source: 'dashboard',
    status: 'needs-you',
    title: 'Waiting on a decision about retry backoff',
    preview: 'Which backoff should the queue use for 429 responses?',
    askSummary: 'Which backoff should the queue use?',
    agentType: 'claude',
    repoName: 'acme-web',
    worktreeName: 'queue-hardening',
    executionHostId: 'ssh:box-a',
    hostKind: 'ssh',
    hostLabel: 'Build box',
    workspaceKind: 'worktree',
    timestamp: NOW - 24 * 60_000,
    unseen: true
  }),
  makeAttentionInboxFixtureItem({
    id: 'local\u0000tab-c:leaf',
    paneKey: 'tab-c:leaf',
    source: 'dashboard',
    status: 'working',
    title: 'Refactor session cookie parser',
    preview: 'Running the strict cookie parser checks…',
    agentType: 'gemini',
    repoName: 'notes-folder',
    worktreeName: 'Research',
    executionHostId: 'local',
    hostKind: 'local',
    workspaceKind: 'folder',
    timestamp: NOW - 3 * 60_000,
    unseen: false
  }),
  makeAttentionInboxFixtureItem({
    id: 'local\u0000tab-d:leaf',
    paneKey: 'tab-d:leaf',
    source: 'dashboard',
    status: 'failed',
    title: 'E2E checkout webhook suite',
    preview: 'Stripe sandbox returned 504 after 30s on retry 2/2.',
    agentType: 'codex',
    repoName: 'acme-web',
    worktreeName: 'checkout-e2e',
    executionHostId: 'local',
    hostKind: 'local',
    workspaceKind: 'worktree',
    timestamp: NOW - 72 * 60_000,
    unseen: false
  }),
  makeAttentionInboxFixtureItem({
    id: 'local\u0000tab-e:leaf',
    paneKey: 'tab-e:leaf',
    source: 'dashboard',
    status: 'done',
    title: 'Migrate docs to v4 index',
    preview: '4,180/4,180 chunks synced; checkpoint cleared.',
    agentType: 'opencode',
    repoName: 'docs',
    worktreeName: 'docs-v4',
    executionHostId: 'local',
    hostKind: 'local',
    workspaceKind: 'worktree',
    timestamp: NOW - 140 * 60_000,
    unseen: false
  })
]

export const populated = defineFixture({
  width: 760,
  render: () => (
    <div className="flex h-[420px] flex-col rounded-xl border border-border bg-background">
      <DashboardAttentionInbox
        items={items}
        now={NOW}
        onOpen={() => undefined}
        onMarkRead={() => undefined}
        onMarkAllRead={() => undefined}
      />
    </div>
  )
})

export const empty = defineFixture({
  width: 640,
  render: () => (
    <div className="flex h-[260px] flex-col">
      <DashboardAttentionInbox
        items={[]}
        now={NOW}
        onOpen={() => undefined}
        onMarkRead={() => undefined}
      />
    </div>
  )
})
