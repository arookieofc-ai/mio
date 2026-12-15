import { afterEach, describe, expect, it, vi } from 'vitest'
import type { BrowserCookieSetResult } from '../../shared/browser/runtime/runtime-browser-contracts'
import type { HandlerContext } from '../dispatch/dispatch'
import { BROWSER_COOKIE_HANDLERS } from './browser-cookie'

vi.mock('./browser-command-target', () => ({
  getBrowserCommandTarget: async () => ({})
}))

afterEach(() => {
  vi.restoreAllMocks()
  process.exitCode = undefined
})

function runCookieHandler(command: string, flags: [string, string][], result: unknown) {
  const call = vi.fn(async () => ({ result }))
  vi.spyOn(console, 'log').mockImplementation(() => {})
  const run = BROWSER_COOKIE_HANDLERS[command]!({
    flags: new Map(flags),
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the handler only calls client.call.
    client: { call } as unknown as HandlerContext['client'],
    cwd: process.cwd(),
    json: false
  })
  return { run, call }
}

describe('browser cookie flags', () => {
  it.each([
    ['path', '   '],
    ['sameSite', '']
  ])('rejects a blank --%s before sending', async (flag, value) => {
    const { run, call } = runCookieHandler(
      'cookie set',
      [
        ['name', 'session'],
        ['value', 'abc'],
        [flag, value]
      ],
      { set: true } satisfies BrowserCookieSetResult
    )

    await expect(run).rejects.toThrow(`Missing value for --${flag}`)
    expect(call).not.toHaveBeenCalled()
  })

  it('exits non-zero when cookie delete removes no cookie', async () => {
    const { run } = runCookieHandler('cookie delete', [['name', 'session']], { deleted: false })

    await run

    expect(process.exitCode).toBe(1)
  })

  it('reports success from the host set field', async () => {
    const { run } = runCookieHandler(
      'cookie set',
      [
        ['name', 'session'],
        ['value', 'abc']
      ],
      { set: true } satisfies BrowserCookieSetResult
    )

    await run

    expect(String(vi.mocked(console.log).mock.calls.at(-1)?.[0])).toBe('Cookie "session" set')
    expect(process.exitCode).toBeUndefined()
  })

  it('exits non-zero when the host reports the cookie was not set', async () => {
    const { run } = runCookieHandler(
      'cookie set',
      [
        ['name', 'session'],
        ['value', 'abc']
      ],
      { set: false } satisfies BrowserCookieSetResult
    )

    await run

    expect(String(vi.mocked(console.log).mock.calls.at(-1)?.[0])).toBe(
      'Failed to set cookie "session"'
    )
    expect(process.exitCode).toBe(1)
  })
})
