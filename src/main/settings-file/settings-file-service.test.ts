import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { closeTestStores, createStore, testState } from '../persistence/persistence-test-harness'
import type { Store } from '../persistence/loading-store/store'
import type { SettingsFileStatus } from '../../shared/settings/settings-file/settings-file-types'
import { SettingsFileService } from './settings-file-service'

let root = ''
let path = ''
const services: SettingsFileService[] = []
const stores: Store[] = []

async function launch(): Promise<{ store: Store; service: SettingsFileService }> {
  const store = createStore()
  stores.push(store)
  const service = new SettingsFileService(store, path)
  services.push(service)
  await service.start()
  return { store, service }
}

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'mio-settings-file-'))
  testState.dir = join(root, 'profile')
  path = join(root, 'home', 'settings.json')
  mkdirSync(join(root, 'home'))
  // A new profile writes its Chat start into the file, which these fixtures leave out.
  const store = createStore()
  store.updateSettings({ agentDefaultSurface: 'terminal' })
  await store.flushAsync()
  await closeTestStores()
})

afterEach(async () => {
  await Promise.all(services.splice(0).map((service) => service.close()))
  for (const store of stores.splice(0)) {
    store.flushOrThrow()
  }
  await closeTestStores()
  rmSync(root, { recursive: true, force: true })
})

it('announces newly held changes once and only announces real status changes', async () => {
  writeFileSync(path, '{"terminal.fontSize": 12}')
  const { store, service } = await launch()
  const changes: SettingsFileStatus[] = []
  service.onStatusChanged((status) => changes.push(status))

  store.updateSettings({ terminalFontSize: 15 })
  expect(changes).toHaveLength(1)
  expect(changes[0]).toMatchObject({ state: 'ok', pendingCount: 1 })

  await service.flush()
  expect(changes).toHaveLength(2)
  expect(changes[1]).toMatchObject({ state: 'ok', pendingCount: 0 })

  await service.flush()
  expect(changes).toHaveLength(2)
})
