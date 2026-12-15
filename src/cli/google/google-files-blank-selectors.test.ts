import { describe, expect, it, vi } from 'vitest'
import type { HandlerContext } from '../dispatch/dispatch'
import { GOOGLE_FILES_HANDLERS } from './google-files'

function context(flags: Record<string, string | boolean>) {
  const call = vi.fn()
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the handler reads only these fields.
  const ctx = {
    flags: new Map(Object.entries(flags)),
    client: { call },
    json: true,
    cwd: '/unused'
  } as unknown as HandlerContext
  return { ctx, call }
}

describe('mio drive|docs|sheets blank selector flags', () => {
  it('refuses a blank --tab instead of acting on the first tab', async () => {
    for (const [command, flags] of [
      ['sheets read', { ref: 's1', tab: '   ' }],
      ['sheets append', { ref: 's1', tab: '', values: '[["a"]]' }]
    ] as const) {
      const { ctx, call } = context(flags)
      await expect(GOOGLE_FILES_HANDLERS[command]!(ctx)).rejects.toThrow('Missing value for --tab')
      expect(call).not.toHaveBeenCalled()
    }
  })

  it('refuses a blank --folder instead of putting the file in the Drive root', async () => {
    const { ctx, call } = context({ title: 'Doc', body: 'hi', folder: ' ' })
    await expect(GOOGLE_FILES_HANDLERS['docs create']!(ctx)).rejects.toThrow(
      'Missing value for --folder'
    )
    expect(call).not.toHaveBeenCalled()
  })

  it('still lists the first Drive page when --query and --page are empty', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const { ctx, call } = context({ query: '', page: '' })
    call.mockResolvedValue({ result: { files: [], account: 'a@x.com' } })
    await GOOGLE_FILES_HANDLERS['drive search']!(ctx)
    expect(call).toHaveBeenCalledWith('google.drive.search', {})
    vi.restoreAllMocks()
  })

  it('forwards an --on quote with its spaces unchanged', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const { ctx, call } = context({ ref: 'd1', body: 'Looks good', on: ' quote ' })
    call.mockResolvedValue({ result: {} })
    await GOOGLE_FILES_HANDLERS['docs comment']!(ctx)
    expect(call).toHaveBeenCalledWith(
      'google.docs.comment',
      expect.objectContaining({ ref: 'd1', on: ' quote ' })
    )
    vi.restoreAllMocks()
  })
})
