import type { MioRuntimeService } from '../../mio-runtime'
import { describe, expect, it, vi } from 'vitest'
import { RpcDispatcher } from '../dispatcher'
import { defineMethod } from '../core'
import { MOBILE_PROJECT_ADMISSION_RUNTIME_CAPABILITY } from '../../../../shared/remote-runtime/protocol/mobile-runtime-capabilities'
import { MOBILE_PROJECT_ADMISSION_RPC_METHODS } from '../server/runtime-rpc-mobile-project-methods'

describe('RPC request admission prologue', () => {
  it('refuses mobile project admission methods before invoking handlers when the host lacks the capability', async () => {
    const getStatus = vi.fn(() => ({ capabilities: [] }))
    const runtimeShape = {
      getRuntimeId: () => 'runtime-a',
      getStatus
    }
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the dispatcher test only needs the runtime identity and status capability surface.
    const runtime = runtimeShape as unknown as MioRuntimeService
    const handler = vi.fn(() => ({ accepted: true }))

    for (const method of MOBILE_PROJECT_ADMISSION_RPC_METHODS) {
      const dispatcher = new RpcDispatcher({
        runtime,
        methods: [
          defineMethod({
            name: method,
            permission: 'workspace',
            params: null,
            handler
          })
        ]
      })

      await expect(
        dispatcher.dispatch(
          { id: `request-${method}`, authToken: 'token', method },
          { clientKind: 'mobile' }
        )
      ).resolves.toMatchObject({
        ok: false,
        error: { code: 'forbidden' }
      })
    }

    expect(handler).not.toHaveBeenCalled()
  })

  it('allows the same methods for a capable mobile host and for the local owner', async () => {
    const getStatus = vi.fn(() => ({ capabilities: [MOBILE_PROJECT_ADMISSION_RUNTIME_CAPABILITY] }))
    const runtimeShape = {
      getRuntimeId: () => 'runtime-a',
      getStatus
    }
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the dispatcher test only needs the runtime identity and status capability surface.
    const runtime = runtimeShape as unknown as MioRuntimeService
    const handler = vi.fn(() => ({ accepted: true }))
    const dispatcher = new RpcDispatcher({
      runtime,
      methods: [
        defineMethod({
          name: 'repo.add',
          permission: 'workspace',
          params: null,
          handler
        })
      ]
    })

    await expect(
      dispatcher.dispatch(
        { id: 'mobile-capable', authToken: 'token', method: 'repo.add' },
        { clientKind: 'mobile' }
      )
    ).resolves.toMatchObject({ ok: true, result: { accepted: true } })
    await expect(
      dispatcher.dispatch({ id: 'owner', authToken: 'token', method: 'repo.add' })
    ).resolves.toMatchObject({ ok: true, result: { accepted: true } })
    expect(handler).toHaveBeenCalledTimes(2)
  })
})
