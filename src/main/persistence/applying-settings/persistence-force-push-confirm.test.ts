import { closeTestStores, createStore, testState } from '../persistence-test-harness'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

beforeEach(() => {
  testState.dir = mkdtempSync(join(tmpdir(), 'mio-force-push-confirm-'))
})

afterEach(async () => {
  await closeTestStores()
  rmSync(testState.dir, { recursive: true, force: true })
})

async function restartWith(skipForcePushConfirm: boolean): Promise<boolean | undefined> {
  const store = createStore()
  store.updateSettings({ skipForcePushConfirm })
  await store.flushAsync()
  await closeTestStores()
  return createStore().getSettings().skipForcePushConfirm
}

it('asks before Force Push by default, and keeps Don’t ask again and its reset across restarts', async () => {
  expect(createStore().getSettings().skipForcePushConfirm).toBe(false)
  await closeTestStores()
  expect(await restartWith(true)).toBe(true)
  await closeTestStores()
  expect(await restartWith(false)).toBe(false)
})
