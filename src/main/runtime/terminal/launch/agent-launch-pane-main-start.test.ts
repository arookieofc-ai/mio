import { afterEach, expect, it } from 'vitest'
import {
  forgetFailedAgentLaunches,
  isAgentLaunchHoldingPane,
  trackRunningAgentLaunchPane
} from '../../../agent-launch/agent-launch-pane-attachment'
import { AGENT_LAUNCH_PANE_REFUSED_CODE } from '../../../../shared/agent-launch/contracts/agent-launch-pane-verdict'
import { makePaneKey } from '../../../../shared/workspace-layout/stable-pane-id'
import { withBoundPane } from '../layout/bind-first-pane.test-fixture'
import {
  setupLayoutOwnerRuntime,
  WORKTREE_ID
} from '../layout/mio-runtime-layout-owner-start-fixture'
import { PaneStartStatuses } from '../surface/pane-start-statuses'
import { spawnInAdmittedPane } from './runtime-pane-admission'

const tabId = 'tab-launch'
const leafId = '66666666-6666-4666-8666-666666666666'
const pane = { worktreeId: WORKTREE_ID, tabId, leafId }
const paneKey = makePaneKey(tabId, leafId)

afterEach(() => forgetFailedAgentLaunches(WORKTREE_ID, null))

function setupPane() {
  const fixture = setupLayoutOwnerRuntime()
  Object.assign(fixture.store, {
    getWorkspaceSessionHostIds: () => ['local'],
    getWorktreeMeta: () => undefined,
    getAllWorktreeMeta: () => ({})
  })
  return fixture
}

it('attaches a concurrent restore to the terminal bound by the pending agent launch', async () => {
  const { runtime, store, session } = setupPane()
  const launch = trackRunningAgentLaunchPane({ worktreeId: WORKTREE_ID, paneKey })
  try {
    await store.admitTerminalPane({
      type: 'createTerminalTab',
      workspace: WORKTREE_ID,
      tabId,
      leafId
    })
    const started = runtime.ensureRestoredPaneStarted(pane)
    const ptyId = 'pty-launch'
    store.setWorkspaceSession(withBoundPane(session(), { ...pane, ptyId }))
    runtime.registerPty(ptyId, WORKTREE_ID, null, { tabId, leafId })
    launch.finish({ kind: 'proceed' })
    await expect(started).resolves.toEqual({ id: ptyId })
  } finally {
    launch.finish({ kind: 'proceed' })
  }
})

it('keeps a temporary resume pane reserved until adoption elsewhere withdraws it', async () => {
  const { runtime, session } = setupPane()
  const statuses = new PaneStartStatuses(() => {
    if (session().terminalLayoutsByTabId[tabId]) {
      expect(statuses.peek(paneKey)).toEqual({ status: 'starting' })
    }
  })
  const resume = spawnInAdmittedPane(
    runtime['store'],
    {
      spawn: async () => ({
        id: 'existing',
        stablePaneOwner: { tabId: 'other', leafId: 'other', handle: 'other' }
      })
    },
    {
      ...pane,
      cols: 80,
      rows: 24,
      agentSessionEnsure: {
        claim: {
          digestVersion: 1,
          keyId: 'key',
          identityDigest: 'a'.repeat(43),
          worktreeScopeDigest: 'b'.repeat(43),
          agent: 'codex'
        },
        surface: { ...pane, terminalHandle: 'handle' }
      },
      startStatus: { sink: statuses, keepOnFailure: false }
    }
  )
  expect(session().terminalLayoutsByTabId[tabId]).toBeDefined()
  const started = runtime.ensureRestoredPaneStarted(pane)
  await expect(resume).resolves.toMatchObject({ id: 'existing' })
  await expect(started).rejects.toThrow(AGENT_LAUNCH_PANE_REFUSED_CODE)
  expect(session().terminalLayoutsByTabId[tabId]).toBeUndefined()
  expect(statuses.peek(paneKey)).toBeNull()
  expect(runtime.startStatusOf(paneKey)).toBeNull()
})

it('holds a failed launch until an explicit restart replaces it', async () => {
  const { runtime, store } = setupPane()
  await store.admitTerminalPane({
    type: 'createTerminalTab',
    workspace: WORKTREE_ID,
    tabId,
    leafId
  })
  const launch = trackRunningAgentLaunchPane({ worktreeId: WORKTREE_ID, paneKey })
  launch.finish({ kind: 'not-started', code: 'agent_session_exited_during_start' })

  await expect(runtime.ensureRestoredPaneStarted(pane)).rejects.toThrow(
    AGENT_LAUNCH_PANE_REFUSED_CODE
  )
  await expect(runtime.ensureRestoredPaneStarted(pane, { restart: true })).resolves.toMatchObject({
    id: 'pty-1'
  })
  expect(isAgentLaunchHoldingPane(WORKTREE_ID, { kind: 'pane', tabId, leafId })).toBe(false)
})
