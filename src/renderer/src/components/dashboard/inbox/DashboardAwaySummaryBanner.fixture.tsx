import { defineFixture } from '../../../component-fixtures/component-fixture'
import { makeAttentionInboxFixtureItem } from './attention-inbox-fixture-item'
import type { AttentionInboxItemFixture } from './attention-inbox-fixture-item'
import type { AwaySummaryGroups, AttentionInboxItem } from './attention-inbox-projection'
import { DashboardAwaySummaryBanner } from './DashboardAwaySummaryBanner'

const NOW = 1_780_000_000_000

function item(
  paneKey: string,
  status: AttentionInboxItem['status'],
  title: string,
  minutesAgo: number,
  extra: Partial<AttentionInboxItemFixture> = {}
): AttentionInboxItem {
  return makeAttentionInboxFixtureItem({
    id: `${extra.executionHostId ?? 'local'}\u0000${paneKey}`,
    paneKey,
    source: 'dashboard',
    status,
    title,
    preview: '',
    agentType: 'codex',
    repoName: 'orca',
    worktreeName: 'workspace',
    executionHostId: 'local',
    hostKind: 'local',
    workspaceKind: 'worktree',
    timestamp: NOW - minutesAgo * 60_000,
    unseen: true,
    ...extra
  })
}

const groups: AwaySummaryGroups = {
  needsYou: [
    item('tab-a:leaf', 'needs-you', 'Approve production schema migration', 6, {
      worktreeName: 'billing-webhooks'
    }),
    item('tab-b:leaf', 'needs-you', 'Waiting on a decision about retry backoff', 24, {
      worktreeName: 'queue-hardening',
      hostKind: 'ssh',
      executionHostId: 'ssh:box-a',
      hostLabel: 'Build box'
    })
  ],
  failed: [
    item('tab-d:leaf', 'failed', 'E2E checkout webhook suite timed out', 72, {
      worktreeName: 'checkout-e2e',
      unseen: false
    })
  ],
  done: [
    item('tab-e:leaf', 'done', 'Migrated docs to the v4 index', 140, {
      worktreeName: 'docs-v4',
      unseen: false
    }),
    item('tab-f:leaf', 'done', 'Refactored the session cookie parser', 220, {
      worktreeName: 'cookie-parser',
      unseen: false
    })
  ]
}

export const recap = defineFixture({
  width: 640,
  render: () => (
    <div className="bg-background p-2">
      <DashboardAwaySummaryBanner
        groups={groups}
        seenAt={NOW - 4 * 60 * 60_000}
        now={NOW}
        onOpen={() => undefined}
        onMarkSeen={() => undefined}
      />
    </div>
  )
})

export const firstLook = defineFixture({
  width: 640,
  render: () => (
    <div className="bg-background p-2">
      <DashboardAwaySummaryBanner
        groups={groups}
        seenAt={null}
        now={NOW}
        onOpen={() => undefined}
        onMarkSeen={() => undefined}
      />
    </div>
  )
})
