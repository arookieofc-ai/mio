import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { ConcurrentFileEditError } from '../../../filesystem/concurrent-file-edit-guard'
import { writeHooksJsonAsync } from './hooks-json-write-async'

let dir = ''

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'mio-hooks-json-cas-'))
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

it('publishes a missing hooks.json exactly once when two installs race to create it', async () => {
  const target = join(dir, 'hooks.json')
  const results = await Promise.allSettled([
    writeHooksJsonAsync(target, { writer: 'A' }, { expectedRaw: null }),
    writeHooksJsonAsync(target, { writer: 'B' }, { expectedRaw: null })
  ])

  expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1)
  const rejected = results.find((result) => result.status === 'rejected')
  expect(rejected?.status === 'rejected' ? rejected.reason : null).toBeInstanceOf(
    ConcurrentFileEditError
  )
  expect([{ writer: 'A' }, { writer: 'B' }]).toContainEqual(
    JSON.parse(readFileSync(target, 'utf8'))
  )
})

it('serializes updates computed from the same snapshot so exactly one wins', async () => {
  const target = join(dir, 'hooks.json')
  const initial = '{"initial":true}\n'
  writeFileSync(target, initial)
  const results = await Promise.allSettled([
    writeHooksJsonAsync(target, { writer: 'A' }, { expectedRaw: initial }),
    writeHooksJsonAsync(target, { writer: 'B' }, { expectedRaw: initial })
  ])

  expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1)
  const rejected = results.find((result) => result.status === 'rejected')
  expect(rejected?.status === 'rejected' ? rejected.reason : null).toBeInstanceOf(
    ConcurrentFileEditError
  )
  expect([{ writer: 'A' }, { writer: 'B' }]).toContainEqual(
    JSON.parse(readFileSync(target, 'utf8'))
  )
})

it('refuses a stale snapshot without touching hooks.json or its backup', async () => {
  const target = join(dir, 'hooks.json')
  const backup = `${target}.bak`
  writeFileSync(target, '{ "user":"new" }\n')
  writeFileSync(backup, '{ "known":"good-backup" }\n')

  await expect(
    writeHooksJsonAsync(target, {}, { expectedRaw: '{ "user":"old" }\n' })
  ).rejects.toBeInstanceOf(ConcurrentFileEditError)

  expect(readFileSync(target, 'utf8')).toBe('{ "user":"new" }\n')
  expect(readFileSync(backup, 'utf8')).toBe('{ "known":"good-backup" }\n')
})

it('keeps the original non-UTF-8 bytes in the rotated backup', async () => {
  const target = join(dir, 'hooks.json')
  const original = Buffer.concat([
    Buffer.from('{"label":"caf'),
    Buffer.from([0xe9]),
    Buffer.from('"}\n')
  ])
  writeFileSync(target, original)

  await writeHooksJsonAsync(
    target,
    { label: 'updated' },
    { expectedRaw: original.toString('utf8') }
  )

  expect(readFileSync(`${target}.bak`).equals(original)).toBe(true)
})
