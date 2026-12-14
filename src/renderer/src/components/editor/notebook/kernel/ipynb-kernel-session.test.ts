// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest'
import type { KernelFrameEvent } from '../../../../../../shared/editor/notebooks/notebook-kernel-types'
import { interruptKernel, runCells, trustNotebook } from './ipynb-kernel-session'
import { getSession, setEnvironment } from './ipynb-kernel-store'

const { startKernel, execute, interrupt, frameHandlers } = vi.hoisted(() => {
  const frameHandlers: ((event: KernelFrameEvent) => void)[] = []
  const api = {
    startKernel: vi.fn(),
    execute: vi.fn(),
    interrupt: vi.fn(),
    onKernelFrame: (handler: (event: KernelFrameEvent) => void) => {
      frameHandlers.push(handler)
      return () => {}
    }
  }
  Object.assign(window, { api: { notebook: api } })
  return { ...api, frameHandlers }
})

vi.mock('@/store/index', () => ({ useAppStore: { subscribe: () => () => {} } }))
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }))

afterEach(() => {
  vi.useRealTimers()
})

it('does not let an earlier interrupt deadline mark a rerun of the same cell as stalled', async () => {
  vi.useFakeTimers()
  const filePath = '/project/interrupt.ipynb'
  const cell = { key: 'cell', code: 'import time; time.sleep(60)' }
  const finish = (): void =>
    frameHandlers.forEach((handler) =>
      handler({ filePath, frame: { type: 'done', status: 'error', execution_count: 1 } })
    )
  startKernel.mockResolvedValue({ status: 'ready' })
  trustNotebook(filePath)
  setEnvironment(filePath, { path: '/envs/a/bin/python', name: 'a' })
  await runCells(filePath, [cell], null)

  interruptKernel(filePath)
  vi.advanceTimersByTime(1_000)
  finish()
  await runCells(filePath, [cell], null)
  vi.advanceTimersByTime(9_000)
  expect(getSession(filePath).interruptStalled).toBe(false)

  interruptKernel(filePath)
  vi.advanceTimersByTime(10_000)
  expect(getSession(filePath).interruptStalled).toBe(true)
  expect(execute).toHaveBeenCalledTimes(2)
  expect(interrupt).toHaveBeenCalledTimes(2)
})
