import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { afterEach, expect, it, vi } from 'vitest'
import { boundChildOutputAfterExit, isIncompleteChildOutput } from './bounded-child-output-drain'

afterEach(() => {
  vi.useRealTimers()
})

it('closes paused pipes after exit and reports incomplete stdout', async () => {
  vi.useFakeTimers()
  const stdout = new PassThrough()
  const stderr = new PassThrough()
  const child = Object.assign(new EventEmitter(), { stdout, stderr })
  const errors: unknown[] = []
  child.on('error', (error) => errors.push(error))
  boundChildOutputAfterExit(child)

  stdout.pause()
  stderr.pause()
  child.emit('exit', 0, null)
  await vi.advanceTimersByTimeAsync(2_999)
  expect(stdout.destroyed).toBe(false)

  await vi.advanceTimersByTimeAsync(2)
  expect(stdout.destroyed).toBe(true)
  expect(stderr.destroyed).toBe(true)
  expect(errors).toEqual([
    expect.objectContaining({ code: 'ERR_MIO_CHILD_STDOUT_DRAIN_INCOMPLETE' })
  ])
  expect(isIncompleteChildOutput(errors[0])).toBe(true)
})

it('stays silent when stdout finished before the quiet window', async () => {
  vi.useFakeTimers()
  const stdout = new PassThrough()
  const stderr = new PassThrough()
  const child = Object.assign(new EventEmitter(), { stdout, stderr })
  const errors: unknown[] = []
  child.on('error', (error) => errors.push(error))
  boundChildOutputAfterExit(child)

  stdout.resume()
  stderr.resume()
  stdout.end('done')
  stderr.end()
  child.emit('exit', 0, null)
  await vi.advanceTimersByTimeAsync(3_001)
  expect(errors).toEqual([])
  expect(stdout.destroyed).toBe(true)
  expect(stderr.destroyed).toBe(true)
})
