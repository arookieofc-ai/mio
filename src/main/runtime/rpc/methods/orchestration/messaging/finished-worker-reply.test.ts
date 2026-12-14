import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ORCHESTRATION_CONTRACT_VERSION } from '../../../../../../shared/orchestration/orchestration-runtime-capabilities'
import { MioRuntimeService } from '../../../../mio-runtime'
import { OrchestrationDb } from '../../../../orchestration/db/orchestration-db'
import { createRootDispatch } from '../../../../orchestration/db/root-dispatch-test-fixture'
import { RpcDispatcher } from '../../../dispatcher'
import { ORCHESTRATION_METHODS } from '../orchestration'

const WORKER = 'term_worker'
const COORDINATOR = 'term_coord'
const PANES: Record<string, string> = {
  [COORDINATOR]: 'tab_coord:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  [WORKER]: 'tab_worker:bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
}

describe('reply to mail from an ended worker', () => {
  let db: OrchestrationDb
  let runtime: MioRuntimeService
  let dispatcher: RpcDispatcher
  let requests = 0

  beforeEach(() => {
    db = new OrchestrationDb(':memory:')
    runtime = new MioRuntimeService(null)
    vi.spyOn(runtime, 'getTerminalHandleForPaneKey').mockReturnValue(null)
    vi.spyOn(runtime, 'getLiveTerminalPaneKey').mockImplementation(
      (handle) => PANES[handle] ?? null
    )
    vi.spyOn(runtime, 'getTerminalPaneKey').mockImplementation((handle) => PANES[handle] ?? null)
    vi.spyOn(runtime, 'notifyMessageArrived').mockImplementation(() => {})
    runtime.setOrchestrationDb(db)
    dispatcher = new RpcDispatcher({ runtime, methods: ORCHESTRATION_METHODS })
  })
  afterEach(() => db.close())

  function call(method: string, params: Record<string, unknown>) {
    requests += 1
    return dispatcher.dispatch({
      id: `call_${requests}`,
      authToken: 'local',
      orchestrationContractVersion: ORCHESTRATION_CONTRACT_VERSION,
      orchestrationRequestId: `request_${requests}`,
      method,
      params
    })
  }

  it('refuses as dispatch_inactive and stores no reply', async () => {
    const run = db.createRun({
      objective: 'Ship it',
      coordinatorHandle: COORDINATOR,
      coordinatorPaneKey: PANES[COORDINATOR]!
    })
    const task = db.createTask({ spec: 'say hello', runId: run.id })
    const dispatch = createRootDispatch(db, task.id, WORKER, PANES[WORKER])
    const escalation = await call('orchestration.send', {
      from: WORKER,
      to: COORDINATOR,
      subject: 'Blocked',
      type: 'escalation',
      payload: JSON.stringify({ taskId: task.id, dispatchId: dispatch.id })
    })
    await call('orchestration.send', {
      from: WORKER,
      subject: 'done',
      type: 'worker_done',
      payload: JSON.stringify({
        taskId: task.id,
        dispatchId: dispatch.id,
        outcome: 'succeeded'
      })
    })
    expect(db.getDispatchContextById(dispatch.id)?.status).toBe('completed')
    vi.spyOn(runtime, 'getLiveTerminalPaneKey').mockImplementation((handle) =>
      handle === COORDINATOR ? PANES[COORDINATOR] : null
    )
    const messagesBefore = db.db.prepare('SELECT COUNT(*) AS n FROM messages').get()

    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a successful send's receipt.
    const escalationId = (escalation as { result: { message: { id: string } } }).result.message.id
    await expect(
      call('orchestration.reply', { id: escalationId, body: 'ok', from: COORDINATOR })
    ).resolves.toMatchObject({
      ok: false,
      error: {
        code: 'dispatch_inactive',
        message: expect.stringContaining(`(Dispatch ${dispatch.id}) has ended`),
        data: { effectsApplied: false, followUp: { kind: 'worker_start' } }
      }
    })
    expect(db.db.prepare('SELECT COUNT(*) AS n FROM messages').get()).toEqual(messagesBefore)
  })
})
