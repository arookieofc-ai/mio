import { afterEach, describe, expect, it, vi } from 'vitest'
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
      { success: true }
    )

    await expect(run).rejects.toThrow(`Missing value for --${flag}`)
    expect(call).not.toHaveBeenCalled()
  })

  it('exits non-zero when cookie delete removes no cookie', async () => {
    const { run } = runCookieHandler('cookie delete', [['name', 'session']], { deleted: false })

    await run

    expect(process.exitCode).toBe(1)
  })
})
