import { afterEach, describe, expect, it, vi } from 'vitest'
import { MioRuntimeService } from '../../../mio-runtime'
import { RpcDispatcher } from '../../dispatcher'
import type { RpcRequest } from '../../core'
import {
  hasBackgroundWindowOpener,
  setBackgroundWindowOpener
} from '../../../../window/activation/background-window-open'
import {
  installMiodDesktopBackgroundWindowOpener,
  MIO_DESKTOP_OPEN_WINDOW_IN_BACKGROUND_FRAME
} from '../../../../miod/host-runtime/miod-desktop-background-window-open'
import { DESKTOP_WINDOW_METHODS } from './desktop-window'

const runtime = new MioRuntimeService()

function dispatchOpenWindowInBackground() {
  const dispatcher = new RpcDispatcher({ runtime, methods: DESKTOP_WINDOW_METHODS })
  const request: RpcRequest = {
    id: 'req-1',
    authToken: 'tok',
    method: 'desktop.openWindowInBackground'
  }
  return dispatcher.dispatch(request)
}

describe('desktop.openWindowInBackground RPC', () => {
  const originalSend = process.send
  const originalConnected = Object.getOwnPropertyDescriptor(process, 'connected')

  afterEach(() => {
    setBackgroundWindowOpener(null)
    process.send = originalSend
    if (originalConnected) {
      Object.defineProperty(process, 'connected', originalConnected)
    } else {
      Reflect.deleteProperty(process, 'connected')
    }
  })

  it('returns requested: false when no desktop opener is registered', async () => {
    setBackgroundWindowOpener(null)
    expect(hasBackgroundWindowOpener()).toBe(false)

    await expect(dispatchOpenWindowInBackground()).resolves.toMatchObject({
      ok: true,
      result: { requested: false }
    })
  })

  it('forwards background open frames over the launcher IPC channel when installed', async () => {
    const sent: unknown[] = []
    Object.defineProperty(process, 'connected', { value: true, configurable: true })
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: tests process.send IPC forwarding in a non-forked worker.
    process.send = vi.fn((message: unknown) => {
      sent.push(message)
      return true
    }) as unknown as typeof process.send

    const uninstall = installMiodDesktopBackgroundWindowOpener()
    expect(hasBackgroundWindowOpener()).toBe(true)

    await expect(dispatchOpenWindowInBackground()).resolves.toMatchObject({
      ok: true,
      result: { requested: true }
    })
    expect(sent).toEqual([{ type: MIO_DESKTOP_OPEN_WINDOW_IN_BACKGROUND_FRAME }])

    uninstall()
    expect(hasBackgroundWindowOpener()).toBe(false)
    await expect(dispatchOpenWindowInBackground()).resolves.toMatchObject({
      ok: true,
      result: { requested: false }
    })
  })
})
