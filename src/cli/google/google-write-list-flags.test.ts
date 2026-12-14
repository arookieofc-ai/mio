import { expect, it, vi } from 'vitest'
import type { HandlerContext } from '../dispatch/dispatch'
import { REPEATED_FLAG_SEPARATOR } from '../arguments/args'
import { GOOGLE_WRITE_HANDLERS } from './google-write'

function context(flags: Record<string, string | boolean>) {
  const call = vi.fn()
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: handlers read only these fields before refusing.
  const ctx = {
    flags: new Map(Object.entries(flags)),
    client: { call },
    cwd: '/unused',
    json: true
  } as unknown as HandlerContext
  return { ctx, call }
}

it.each([
  { name: 'add', flags: { add: '', remove: 'inbox' } },
  { name: 'remove', flags: { add: 'inbox', remove: '' } },
  { name: 'add', flags: { add: `${REPEATED_FLAG_SEPARATOR}inbox`, remove: 'inbox' } },
  { name: 'add', flags: { add: `Work${REPEATED_FLAG_SEPARATOR}`, remove: 'inbox' } }
])('rejects an empty --$name before calling Google', async ({ name, flags }) => {
  const { ctx, call } = context({ ref: 'gmail:thread:t-1', ...flags })
  await expect(GOOGLE_WRITE_HANDLERS['gmail label']!(ctx)).rejects.toThrow(
    new RegExp(`--${name} "" doesn.t list anything.`)
  )
  expect(call).not.toHaveBeenCalled()
})

it.each(['draft', 'reply-to', 'forward'])(
  'rejects an empty --%s draft reference before calling Google',
  async (name) => {
    const { ctx, call } = context({ [name]: '', body: 'Shorter version' })
    await expect(GOOGLE_WRITE_HANDLERS['gmail draft']!(ctx)).rejects.toThrow(
      `Missing value for --${name}`
    )
    expect(call).not.toHaveBeenCalled()
  }
)
