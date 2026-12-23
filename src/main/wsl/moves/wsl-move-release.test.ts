import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { z } from 'zod'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Automation } from '../../../shared/automations/automation-definition'
import type { AutomationRunStatus } from '../../../shared/automations/history/automation-run'
import { parseMiodMigrationManifest } from '../../../shared/miod-migration/miod-migration-manifest-validation'
import type { MiodMigrationDormantStatePayload } from '../../../shared/miod-migration/miod-migration-manifest'
import type { WslMoveCutover } from '../../../shared/wsl-move/wsl-move-cutover'
import { computeMiodMigrationManifestSha256 } from '../../miod/migration/miod-migration-manifest-digest'
import {
  closeTestStores,
  createStore,
  makeRepo,
  testState
} from '../../persistence/persistence-test-harness'
import { wslMoveCutoverFixture } from '../../persistence/__fixtures__/wsl-mover/wsl-move-cutover-fixture'
import { seedWslMoveCutover } from '../../persistence/__fixtures__/wsl-mover/wsl-move-journal-seeding'
import {
  listWslMoveCutovers,
  scanWslMoveCutovers
} from '../../persistence/moving-wsl-projects/cutover-recovery/wsl-move-cutover-journal'
import { resetWslMoveDesktopRewriteStoresForTests } from '../../persistence/moving-wsl-projects/desktop-state/wsl-move-desktop-rewrite-stores'
import type { Store } from '../../persistence/loading-store/store'
import type { HostRequest } from './wsl-move-destination'
import { createWslMoveRelease } from './wsl-move-release'

const distro = 'ubuntu'
const environmentId = 'wsl:ubuntu'
const distroGuid = '11111111-1111-1111-1111-111111111111'
const repoId = 'repo-1'
const automationId = 'auto-1'
const workspaceId = `${repoId}::/home/dev/${repoId}`

let userDataPath: string
let store: Store

beforeEach(() => {
  userDataPath = mkdtempSync(join(tmpdir(), 'wsl-move-release-'))
  testState.dir = userDataPath
  store = createStore()
})

afterEach(async () => {
  resetWslMoveDesktopRewriteStoresForTests()
  await closeTestStores()
  rmSync(userDataPath, { recursive: true, force: true })
})

const automationIdParams = z.object({ id: z.string() })
const automationUpdateParams = z.object({
  id: z.string(),
  updates: z.object({ enabled: z.boolean() })
})
const automationRunsParams = z.object({
  automationId: z.string().optional(),
  limit: z.number().int().positive().optional(),
  cursor: z.string().optional()
})

function seedCatalog({ retained = true } = {}): Automation {
  store.addRepo(
    makeRepo({
      id: repoId,
      path: `/home/dev/${repoId}`,
      ...(retained ? { miodRetained: { migrationId: 'move-1', environmentId } } : {})
    })
  )
  store.createAutomation(
    {
      name: 'Moved automation',
      prompt: 'run',
      agentId: 'claude',
      projectId: repoId,
      workspaceMode: 'existing',
      workspaceId,
      timezone: 'UTC',
      rrule: 'FREQ=DAILY;INTERVAL=1',
      dtstart: Date.UTC(2026, 0, 1),
      enabled: true,
      missedRunGraceMinutes: 60
    },
    { id: automationId }
  )
  store.updateAutomation(automationId, { enabled: false })
  const automation = store.listAutomations().find((row) => row.id === automationId)
  if (!automation) {
    throw new Error('expected the moved automation')
  }
  return automation
}

function dormantState(automation: Automation): MiodMigrationDormantStatePayload {
  return {
    version: 1,
    worktreeMeta: [],
    worktreeLineage: [],
    workspaceLineage: [],
    sparsePresets: [],
    retiredWorktreeNames: [],
    retiredWorktreeNamespaces: [],
    automations: [
      {
        ...automation,
        executionTargetType: 'local',
        executionTargetId: 'local',
        executionTargetGeneration: undefined,
        schedulerOwner: 'remote_host_service',
        enabled: false
      }
    ]
  }
}

function withDistroGuid(cutover: WslMoveCutover): WslMoveCutover {
  const { manifestSha256: _sha256, ...unsignedWithGuid } = parseMiodMigrationManifest({
    ...cutover.manifest,
    source: { ...cutover.manifest.source, distroGuid }
  })
  const manifestSha256 = computeMiodMigrationManifestSha256(unsignedWithGuid)
  return {
    ...cutover,
    manifest: {
      ...cutover.manifest,
      source: { ...cutover.manifest.source, distroGuid },
      payload: unsignedWithGuid.payload,
      manifestSha256
    },
    manifestSha256
  }
}

function seedMove(automation: Automation): WslMoveCutover {
  const move = withDistroGuid(
    wslMoveCutoverFixture(
      'move-1',
      'retained',
      { automationsToReenable: [automationId] },
      { repoIds: [repoId] },
      dormantState(automation),
      distro
    )
  )
  seedWslMoveCutover(userDataPath, move)
  return move
}

function seedMovedCatalog(options?: { retained?: boolean }): WslMoveCutover {
  return seedMove(seedCatalog(options))
}

function automationRun(status: AutomationRunStatus) {
  return { automationId, status }
}

function terminalListReply(rows: unknown[]) {
  return {
    terminals: rows,
    totalCount: rows.length,
    truncated: false,
    hostScope: { hostIds: ['local'], omittedHostIds: [] }
  }
}

function createHost({
  runHistory = [automationRun('completed')],
  terminalRows = [],
  terminalReply,
  heldRepoIds = [repoId],
  automationShowError
}: {
  runHistory?: ReturnType<typeof automationRun>[]
  terminalRows?: unknown[]
  terminalReply?: unknown
  heldRepoIds?: string[]
  automationShowError?: Error
} = {}) {
  const automation = { enabled: true, updatedAt: 1 }
  const request: HostRequest = async (method, params) => {
    if (method === 'automation.show') {
      if (automationShowError) {
        throw automationShowError
      }
      automationIdParams.parse(params)
      return { automation }
    }
    if (method === 'automation.update') {
      const input = automationUpdateParams.parse(params)
      if (input.id !== automationId) {
        throw new Error('Automation not found')
      }
      automation.enabled = input.updates.enabled
      automation.updatedAt += 1
      return { automation }
    }
    if (method === 'automation.runs') {
      const input = automationRunsParams.parse(params)
      const runs = input.automationId
        ? runHistory.filter((run) => run.automationId === input.automationId)
        : runHistory
      const start = Number(input.cursor ?? 0)
      const end = start + (input.limit ?? runs.length)
      return { runs: runs.slice(start, end), nextCursor: end < runs.length ? String(end) : null }
    }
    if (method === 'terminal.list') {
      return terminalReply ?? terminalListReply(terminalRows)
    }
    throw new Error(`unexpected host method ${method}`)
  }
  return { automation, request, heldRepoIds }
}

function releaseFor(host: ReturnType<typeof createHost>) {
  return createWslMoveRelease({
    store,
    userDataPath,
    ready: () => true,
    host: {
      isDistroRegistered: async () => true,
      connectHost: async () => ({
        distroGuid,
        environmentId,
        readHolding: async () => ({ repoIds: host.heldRepoIds, folderWorkspaceIds: [] }),
        request: host.request
      }),
      readHostInventory: async () => ({ state: 'present' }),
      hostKeptForPeers: () => false
    }
  })
}

async function useHereAgain(release: ReturnType<typeof releaseFor>) {
  return release.useProjectHereAgain({ kind: 'repo', id: repoId })
}

function localAutomation() {
  return store.listAutomations().find((row) => row.id === automationId)
}

function retainedRepo() {
  return store.getRepos().find((row) => row.id === repoId)
}

describe('WSL move release', () => {
  it('releases a retained move only after host activity is quiet and restores both copies durably', async () => {
    seedMovedCatalog()
    const host = createHost()
    const result = await useHereAgain(releaseFor(host))
    expect(result).toMatchObject({ released: true, distro, repoIds: [repoId] })
    expect(scanWslMoveCutovers(userDataPath)).toEqual([])
    expect(host.automation.enabled).toBe(false)
    expect(localAutomation()?.enabled).toBe(true)
    expect(retainedRepo()?.miodRetained).toBeUndefined()
  })

  it('refuses while a terminal in the moved scope is live and restores the host automation', async () => {
    const move = seedMovedCatalog()
    const host = createHost({ terminalRows: [{ worktreeId: workspaceId }] })
    const result = await useHereAgain(releaseFor(host))
    expect(result).toMatchObject({ released: false, reason: 'host-still-running' })
    expect(host.automation.enabled).toBe(true)
    expect(localAutomation()?.enabled).toBe(false)
    expect(retainedRepo()?.miodRetained).toEqual({ migrationId: move.migrationId, environmentId })
    expect(listWslMoveCutovers(userDataPath).map((row) => row.migrationId)).toEqual(['move-1'])
  })

  it('keeps the cutover when the terminal census is incomplete', async () => {
    seedMovedCatalog()
    const host = createHost({
      terminalReply: { terminals: [], totalCount: 0, truncated: false }
    })
    const result = await useHereAgain(releaseFor(host))
    expect(result).toMatchObject({
      released: false,
      reason: 'host-unreachable',
      detail: 'wsl_move_terminal_list_incomplete'
    })
    expect(host.automation.enabled).toBe(true)
    expect(localAutomation()?.enabled).toBe(false)
    expect(listWslMoveCutovers(userDataPath).map((row) => row.migrationId)).toEqual(['move-1'])
  })

  it('pages automation history before accepting the host as quiet', async () => {
    seedMovedCatalog()
    const completed = Array.from({ length: 100 }, () => automationRun('completed'))
    const active = automationRun('dispatched')
    const host = createHost({ runHistory: [...completed, active] })
    const result = await useHereAgain(releaseFor(host))
    expect(result).toMatchObject({ released: false, reason: 'host-still-running' })
    expect(host.automation.enabled).toBe(true)
    expect(localAutomation()?.enabled).toBe(false)
    expect(listWslMoveCutovers(userDataPath).map((row) => row.migrationId)).toEqual(['move-1'])
  })

  it('reports a local durable-write failure separately and remains safe to retry', async () => {
    seedMovedCatalog()
    const host = createHost()
    const release = releaseFor(host)
    const flush = vi
      .spyOn(store, 'flushPendingOrThrowAsync')
      .mockRejectedValueOnce(new Error('disk full'))
    const first = await useHereAgain(release)
    expect(first).toMatchObject({ released: false, reason: 'failed', detail: 'disk full' })
    expect(host.automation.enabled).toBe(true)
    expect(localAutomation()?.enabled).toBe(false)
    expect(listWslMoveCutovers(userDataPath).map((row) => row.migrationId)).toEqual(['move-1'])
    flush.mockRestore()
    const second = await useHereAgain(release)
    expect(second).toMatchObject({ released: true, repoIds: [repoId] })
    expect(scanWslMoveCutovers(userDataPath)).toEqual([])
    expect(host.automation.enabled).toBe(false)
    expect(localAutomation()?.enabled).toBe(true)
  })

  it('reports host transport failure as host unavailable without changing local state', async () => {
    seedMovedCatalog()
    const host = createHost({ automationShowError: new Error('socket closed') })
    const result = await useHereAgain(releaseFor(host))
    expect(result).toMatchObject({
      released: false,
      reason: 'host-unreachable',
      detail: 'host-automations'
    })
    expect(localAutomation()?.enabled).toBe(false)
    expect(retainedRepo()?.miodRetained).toEqual({ migrationId: 'move-1', environmentId })
    expect(listWslMoveCutovers(userDataPath).map((row) => row.migrationId)).toEqual(['move-1'])
  })

  it('retains local bindings when the destination has lost the moved repository', async () => {
    seedMovedCatalog()
    const host = createHost({ heldRepoIds: ['different-repo'] })
    expect(await useHereAgain(releaseFor(host))).toMatchObject({
      released: false,
      reason: 'failed',
      detail: 'wsl_move_host_holding_changed'
    })
    expect(host.automation.enabled).toBe(true)
    expect(localAutomation()?.enabled).toBe(false)
    expect(retainedRepo()?.miodRetained).toEqual({ migrationId: 'move-1', environmentId })
    expect(listWslMoveCutovers(userDataPath).map((row) => row.migrationId)).toEqual(['move-1'])
  })

  it('refuses before touching the host when the retained local binding is missing', async () => {
    seedMovedCatalog({ retained: false })
    const host = createHost()
    const result = await useHereAgain(releaseFor(host))
    expect(result).toMatchObject({
      released: false,
      reason: 'failed',
      detail: 'wsl_move_source_not_retained'
    })
    expect(host.automation.enabled).toBe(true)
    expect(localAutomation()?.enabled).toBe(false)
    expect(listWslMoveCutovers(userDataPath).map((row) => row.migrationId)).toEqual(['move-1'])
  })
})
