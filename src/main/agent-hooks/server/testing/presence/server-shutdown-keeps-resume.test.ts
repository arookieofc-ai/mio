import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AgentProcessPresence } from '../../../../../shared/agent-status/process/agent-process-presence'
import type { SleepingAgentSessionRecord } from '../../../../../shared/agent-session/lifecycle/agent-session-resume'
import { AgentHookServer } from '../../agent-hook-server'
import { paneAgentIdentity, refusesPaneResume } from '../../pane-agent-identity'
import { buildBody, PANE, postHookEvent } from '../server.test-fixtures'

const shutdownState = vi.hoisted(() => ({ hostShuttingDown: false }))
vi.mock('../../../../startup/quit/host-shutdown-state', () => ({
  isHostShuttingDown: () => shutdownState.hostShuttingDown
}))
vi.mock('../../../../telemetry/client', () => ({ track: vi.fn() }))
vi.mock('../../../../telemetry/cohort-classifier', () => ({ getCohortAtEmit: () => ({}) }))

const platform: 'darwin' | 'linux' | 'win32' =
  process.platform === 'win32' || process.platform === 'linux' ? process.platform : 'darwin'
const agentProcess = { pid: 4001, platform, startTime: 'birth-4001' }
const endedPresence: AgentProcessPresence = {
  agent: 'claude',
  process: agentProcess,
  ended: true
}

describe('an agent ending during host shutdown', () => {
  let server: AgentHookServer
  let userDataPath: string
  let retireSavedRecord: (
    paneKey: string,
    exitedAt: number
  ) => SleepingAgentSessionRecord | undefined

  beforeEach(async () => {
    shutdownState.hostShuttingDown = false
    userDataPath = mkdtempSync(join(tmpdir(), 'mio-shutdown-exit-'))
    server = new AgentHookServer()
    await server.start({ env: 'production', userDataPath })
    retireSavedRecord = () => undefined
    server.setTerminalPaneLifecycle({
      retireSavedRecord,
      ownsProcess: () => true,
      isStopping: () => false,
      isReversibleStop: () => false,
      isPlaced: () => true
    })
    for (const event of ['SessionStart', 'UserPromptSubmit']) {
      const response = await postHookEvent(
        server,
        buildBody(
          { hook_event_name: event, session_id: 'session-a', source: 'startup', prompt: 'task' },
          { agentProcess: JSON.stringify(agentProcess) }
        )
      )
      expect(response.status).toBe(204)
    }
  })

  afterEach(() => {
    shutdownState.hostShuttingDown = false
    server.stop()
    rmSync(userDataPath, { recursive: true, force: true })
  })

  const reconcile = () =>
    server.reconcileEndedProcessForPaneKeys([PANE], {
      preserveResumeIdentity: true,
      endedPresence
    })

  const restart = async (): Promise<void> => {
    server.stop()
    server = new AgentHookServer()
    await server.start({ env: 'production', userDataPath })
  }

  it('keeps the resume when the exit lands during host shutdown', () => {
    shutdownState.hostShuttingDown = true
    reconcile()
    expect(server.paneAgentIdentity(PANE)?.ended).toBe(true)
    expect(server.paneAgentIdentity(PANE)?.resumeKept).toBe(true)
    expect(refusesPaneResume(server.paneAgentIdentity(PANE))).toBe(false)
  })

  it('retires the resume when the exit is not the host shutting down', async () => {
    reconcile()
    expect(server.paneAgentIdentity(PANE)?.ended).toBe(true)
    expect(server.paneAgentIdentity(PANE)?.resumeKept).toBeUndefined()
    expect(refusesPaneResume(server.paneAgentIdentity(PANE))).toBe(true)

    await restart()
    expect(refusesPaneResume(server.paneAgentIdentity(PANE))).toBe(true)
  })

  it('keeps a user-retired exit retired when shutdown records the same exit again', async () => {
    reconcile()

    shutdownState.hostShuttingDown = true
    reconcile()
    expect(server.paneAgentIdentity(PANE)?.resumeKept).toBeUndefined()
    expect(refusesPaneResume(server.paneAgentIdentity(PANE))).toBe(true)

    await restart()
    expect(refusesPaneResume(server.paneAgentIdentity(PANE))).toBe(true)
  })

  it('restores the kept resume from the saved status file', async () => {
    shutdownState.hostShuttingDown = true
    reconcile()
    await restart()
    expect(server.paneAgentIdentity(PANE)?.ended).toBe(true)
    expect(server.paneAgentIdentity(PANE)?.resumeKept).toBe(true)
    expect(refusesPaneResume(server.paneAgentIdentity(PANE))).toBe(false)
  })
})

describe('restoring a saved resume whose agent ended', () => {
  const record: SleepingAgentSessionRecord = {
    paneKey: PANE,
    tabId: 'tab-1',
    worktreeId: 'wt-1',
    agent: 'claude',
    providerSession: { key: 'session_id', id: 'session-a' },
    prompt: 'task',
    state: 'working',
    origin: 'live',
    capturedAt: 1,
    updatedAt: 1
  }

  it('resumes when the exit kept the conversation', () => {
    const identity = paneAgentIdentity({
      paneKey: PANE,
      savedRecord: record,
      worktreeId: 'wt-1',
      exitedAt: 2,
      exitKeptResume: true
    })
    expect(identity?.ended).toBe(true)
    expect(refusesPaneResume(identity)).toBe(false)
  })

  it('opens a plain shell when the user ended the conversation', () => {
    const identity = paneAgentIdentity({
      paneKey: PANE,
      savedRecord: record,
      worktreeId: 'wt-1',
      exitedAt: 2
    })
    expect(refusesPaneResume(identity)).toBe(true)
  })
})
