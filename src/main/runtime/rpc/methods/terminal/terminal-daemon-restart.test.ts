import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MioRuntimeService } from '../../../mio-runtime'
import { RpcDispatcher } from '../../dispatcher'
import type { RpcRequest } from '../../core'
import type { RpcCallerScope } from '../../callers/rpc-caller-scope'
import { TERMINAL_DAEMON_METHODS } from './terminal-daemon'

const mocks = vi.hoisted(() => ({
  restartDaemon: vi.fn()
}))

vi.mock('../../../../daemon/providers/lifecycle/daemon-provider-restart', () => ({
  restartDaemon: mocks.restartDaemon
}))

const runtime = new MioRuntimeService()

function dispatch(method: string, callerScope?: RpcCallerScope) {
  const dispatcher = new RpcDispatcher({ runtime, methods: TERMINAL_DAEMON_METHODS, callerScope })
  const request: RpcRequest = { id: 'req-1', authToken: 'tok', method }
  return dispatcher.dispatch(request)
}

describe('terminalDaemon.restart RPC', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('restarts the local terminal daemon and returns killedCount', async () => {
    mocks.restartDaemon.mockResolvedValue({ killedCount: 2 })

    const response = await dispatch('terminalDaemon.restart')

    expect(response).toMatchObject({ ok: true, result: { killedCount: 2 } })
  })

  it('denies mobile callers from restarting the host terminal daemon', async () => {
    const response = await dispatch('terminalDaemon.restart', { kind: 'mobile' })

    expect(response).toMatchObject({ ok: false, error: { code: 'forbidden' } })
    expect(mocks.restartDaemon).not.toHaveBeenCalled()
  })
})
