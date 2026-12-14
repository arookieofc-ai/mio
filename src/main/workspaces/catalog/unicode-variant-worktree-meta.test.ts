import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { hostWorktreeTarget } from '../../../shared/worktree/host-qualified-identity'
import { getDefaultWorkspaceSession } from '../../../shared/mio-profiles/constants'
import { terminalTab } from '../../persistence/__fixtures__/wsl-mover/wsl-mover-profile-rows'
import {
  closeTestStores,
  createStore,
  makeRepo,
  testState
} from '../../persistence/persistence-test-harness'
import type { Store } from '../../persistence/loading-store/store'
import { adoptUnicodeVariantWorktreeMeta } from './unicode-variant-worktree-meta'

// #51798: metadata keyed by the NFD spelling must be found when git lists the NFC spelling.
// Escapes keep the two Unicode spellings of the same visible name distinct in source.
const NFD = 'ア\u30d5\u309aリ'
const NFC = 'ア\u30d7リ'
const nfdId = `repo-1::/v/${NFD}/task`
const nfcId = `repo-1::/v/${NFC}/task`
const local = (id: string) => hostWorktreeTarget({ id, hostId: 'local' })
const gitRows = [{ path: '/v/repo' }, { path: `/v/${NFC}/task` }]

function sessionWithTabIn(worktreeId: string) {
  return {
    ...getDefaultWorkspaceSession(),
    tabsByWorktree: { [worktreeId]: [terminalTab(`tab-${worktreeId}`, worktreeId, null, null)] }
  }
}

describe('worktree metadata saved under another Unicode spelling of a listed path', () => {
  const realPlatform = process.platform
  beforeEach(() => {
    Object.defineProperty(process, 'platform', { configurable: true, value: 'darwin' })
    testState.dir = mkdtempSync(join(tmpdir(), 'mio-unicode-meta-'))
  })
  afterEach(async () => {
    Object.defineProperty(process, 'platform', { configurable: true, value: realPlatform })
    await closeTestStores()
    rmSync(testState.dir, { recursive: true, force: true })
  })

  const setup = () => {
    const store = createStore()
    const repo = makeRepo({ id: 'repo-1', path: '/v/repo', externalWorktreeVisibility: 'hide' })
    store.addRepo(repo)
    store.setWorktreeMeta(local(nfdId), { displayName: 'Old task', mioCreatedAt: 1, sortOrder: 7 })
    return { store, repo }
  }

  const reload = async (store: Store): Promise<Store> => {
    await store.flushPendingOrThrowAsync()
    await closeTestStores()
    return createStore()
  }

  it('re-keys saved NFD metadata and sessions over the scan stamp at the listed NFC path', async () => {
    const { store: written, repo } = setup()
    written.setWorkspaceSession(sessionWithTabIn(nfdId))
    // What the runtime scan join writes for a listed checkout without metadata.
    written.setWorktreeMeta(local(nfcId), {})
    const store = await reload(written)

    adoptUnicodeVariantWorktreeMeta(store, repo, gitRows)

    const reloaded = await reload(store)
    expect(reloaded.getWorktreeMetaForHost(nfcId, 'local')).toMatchObject({
      displayName: 'Old task',
      sortOrder: 7
    })
    expect(reloaded.getWorktreeMetaForHost(nfdId, 'local')).toBeUndefined()
    expect(Object.keys(reloaded.getWorkspaceSession().tabsByWorktree)).toEqual([nfcId])
  })

  it.each<[string, (store: Store) => void]>([
    ['metadata', (store) => store.setWorktreeMeta(local(nfcId), { displayName: 'Current task' })],
    ['a saved session', (store) => store.setWorkspaceSession(sessionWithTabIn(nfcId))]
  ])('leaves both spellings untouched when the NFC id already holds %s', (_, seed) => {
    const { store, repo } = setup()
    store.setWorkspaceSession(sessionWithTabIn(nfdId))
    seed(store)
    const before = {
      nfc: store.getWorktreeMetaForHost(nfcId, 'local'),
      session: store.getWorkspaceSession()
    }

    adoptUnicodeVariantWorktreeMeta(store, repo, gitRows)

    expect(store.getWorktreeMetaForHost(nfdId, 'local')?.displayName).toBe('Old task')
    expect(store.getWorktreeMetaForHost(nfcId, 'local')).toEqual(before.nfc)
    expect(store.getWorkspaceSession()).toEqual(before.session)
  })

  it('leaves the NFD state in place when another host owns its raw bucket', () => {
    const store = createStore()
    const repo = makeRepo({ id: 'repo-1', path: '/v/repo', externalWorktreeVisibility: 'hide' })
    store.addRepo(repo)
    // The first host to write a locator owns its raw metadata, session and lineage buckets.
    store.setWorktreeMeta(hostWorktreeTarget({ id: nfdId, hostId: 'ssh:box' }), {})
    store.setWorktreeMeta(local(nfdId), { displayName: 'Old task', mioCreatedAt: 1 })

    adoptUnicodeVariantWorktreeMeta(store, repo, gitRows)

    expect(store.getWorktreeMetaForHost(nfdId, 'local')?.displayName).toBe('Old task')
    expect(store.getWorktreeMetaForHost(nfcId, 'local')).toBeUndefined()
  })

  it('migrates nothing off macOS, where the two spellings are different folders', () => {
    Object.defineProperty(process, 'platform', { configurable: true, value: 'linux' })
    const { store, repo } = setup()

    adoptUnicodeVariantWorktreeMeta(store, repo, gitRows)

    expect(store.getWorktreeMetaForHost(nfdId, 'local')?.displayName).toBe('Old task')
    expect(store.getWorktreeMetaForHost(nfcId, 'local')).toBeUndefined()
  })
})
