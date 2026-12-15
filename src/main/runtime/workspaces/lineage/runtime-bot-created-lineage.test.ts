import { describe, expect, it } from 'vitest'
import { botCreatedLineage } from './runtime-bot-created-lineage'
import {
  withLineageProvenance,
  type ResolvedWorkspaceParent,
  type WorktreeLineageResolution
} from './runtime-worktree-lineage-resolution'

const botHome: ResolvedWorkspaceParent = {
  type: 'folder',
  workspaceKey: 'folder:home-nova',
  folderWorkspace: {
    id: 'home-nova',
    projectGroupId: 'nova',
    name: 'Nova',
    folderPath: '/work/nova',
    linkedTask: null,
    comment: '',
    isArchived: false,
    isUnread: false,
    isPinned: false,
    sortOrder: 0,
    lastActivityAt: 1,
    createdAt: 1,
    updatedAt: 1
  },
  instanceId: 'inst-home'
}

const provenance = { taskId: 'task-1', orchestrationRunId: 'run-1' }

describe('botCreatedLineage', () => {
  it('leaves an explicit no-parent create unnested under the project', () => {
    const resolution: WorktreeLineageResolution = {
      kind: 'none',
      warnings: [],
      orchestrationProvenance: provenance
    }
    expect(botCreatedLineage(resolution, botHome, { noParent: true })).toBe(resolution)
  })

  it('nests an automatic create under the bot home', () => {
    expect(botCreatedLineage({ kind: 'none', warnings: [] }, botHome, {})).toEqual({
      kind: 'lineage',
      parent: botHome,
      origin: 'orchestration',
      capture: { source: 'orchestration-context', confidence: 'explicit' }
    })
  })
})

describe('withLineageProvenance', () => {
  it('stamps parentless task provenance from the resolution', () => {
    const resolution: WorktreeLineageResolution = {
      kind: 'none',
      warnings: [],
      orchestrationProvenance: provenance
    }
    expect(withLineageProvenance({}, resolution)).toEqual({
      orchestrationProvenance: provenance
    })
  })
})
