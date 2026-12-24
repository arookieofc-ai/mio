import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installFakeAppEnvironment } from '../../../config/scripts/test-runtime/environment/vitest-host-ports-setup'
import {
  existsSync,
  linkSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  renameSync
} from 'node:fs'
import { removeTreeSync } from '../../shared/file-write/windows-transient-lock-removal'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { openProfileStateDatabase } from '../persistence/profile-state/database/profile-state-database'
import {
  createDefaultLocalMioProfile,
  DEFAULT_LOCAL_MIO_PROFILE_ID,
  MIO_PROFILE_INDEX_SCHEMA_VERSION,
  type MioProfileIndex
} from '../../shared/mio-profiles/mio-profiles'

const testState = { dir: '' }

// Profile resolution uses AppEnvironment; an Electron mock would leave the global fake directory.
installFakeAppEnvironment({ getPath: () => testState.dir })

async function loadProfileIndexStore() {
  vi.resetModules()
  return import('./profile-index-store')
}

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, 'utf-8'))
}

describe('profile index store', () => {
  beforeEach(() => {
    testState.dir = mkdtempSync(join(tmpdir(), 'mio-profile-test-'))
    // Global test setup reinstalls its own fake before each test.
    installFakeAppEnvironment({ getPath: () => testState.dir })
  })

  afterEach(() => {
    removeTreeSync(testState.dir)
  })

  it('opens prior fork state and keeps changes made after the first migration', async () => {
    const profile = createDefaultLocalMioProfile(1)
    const profileDirectory = join(testState.dir, 'profiles', profile.id)
    mkdirSync(profileDirectory, { recursive: true })
    writeFileSync(
      join(testState.dir, 'orca-profile-index.json'),
      JSON.stringify({
        schemaVersion: MIO_PROFILE_INDEX_SCHEMA_VERSION,
        activeProfileId: profile.id,
        profiles: [profile]
      })
    )
    writeFileSync(join(profileDirectory, 'orca-data.json'), '{"repos":[{"id":"before"}]}')

    const { migratePreviousProfileFiles } = await import('./migrate-mio-profile-files')
    await migratePreviousProfileFiles(testState.dir)
    const { ensureActiveMioProfile } = await loadProfileIndexStore()
    const active = ensureActiveMioProfile()
    expect(readJson(active.dataFile)).toEqual({ repos: [{ id: 'before' }] })

    writeFileSync(active.dataFile, '{"repos":[{"id":"after"}]}')
    await migratePreviousProfileFiles(testState.dir)
    expect(readJson(active.dataFile)).toEqual({ repos: [{ id: 'after' }] })
    expect(readJson(join(profileDirectory, 'orca-data.json'))).toEqual({
      repos: [{ id: 'before' }]
    })
  })

  it('uses an existing active profile data file without overwriting it from legacy state', async () => {
    const profileId = 'work-profile'
    const profileDirectory = join(testState.dir, 'profiles', profileId)
    const profileData = { schemaVersion: 1, repos: [{ id: 'profile-repo' }] }
    mkdirSync(profileDirectory, { recursive: true })
    writeFileSync(join(profileDirectory, 'mio-data.json'), JSON.stringify(profileData), 'utf-8')
    writeFileSync(
      join(testState.dir, 'mio-data.json'),
      JSON.stringify({ schemaVersion: 1, repos: [{ id: 'legacy-repo' }] }),
      'utf-8'
    )
    const index: MioProfileIndex = {
      schemaVersion: MIO_PROFILE_INDEX_SCHEMA_VERSION,
      activeProfileId: profileId,
      profiles: [
        {
          id: profileId,
          name: 'Work',
          avatar: { kind: 'initials', initials: 'W', color: 'neutral' },
          kind: 'local',
          createdAt: 1,
          updatedAt: 1,
          lastOpenedAt: 1
        }
      ]
    }
    writeFileSync(join(testState.dir, 'mio-profile-index.json'), JSON.stringify(index), 'utf-8')

    const { ensureActiveMioProfile } = await loadProfileIndexStore()
    const activeProfile = ensureActiveMioProfile()

    expect(activeProfile.profile.id).toBe(profileId)
    expect(activeProfile.dataFile).toBe(join(profileDirectory, 'mio-data.json'))
    expect(activeProfile.stateDatabaseFile).toBe(join(profileDirectory, 'profile-state.db'))
    expect(readJson(activeProfile.dataFile)).toEqual(profileData)
  })

  it('does not copy legacy JSON into a database-only default profile', async () => {
    writeFileSync(
      join(testState.dir, 'mio-data.json'),
      JSON.stringify({ settings: { theme: 'legacy' } }),
      'utf-8'
    )
    const profileDirectory = join(testState.dir, 'profiles', DEFAULT_LOCAL_MIO_PROFILE_ID)
    mkdirSync(profileDirectory, { recursive: true })
    const database = openProfileStateDatabase(
      join(profileDirectory, 'profile-state.db'),
      DEFAULT_LOCAL_MIO_PROFILE_ID
    )
    database.db.close()

    const { ensureActiveMioProfile } = await loadProfileIndexStore()
    const activeProfile = ensureActiveMioProfile()

    expect(activeProfile.stateDatabaseFile).toBe(join(profileDirectory, 'profile-state.db'))
    expect(existsSync(activeProfile.dataFile)).toBe(false)
    expect(readFileSync(join(testState.dir, 'mio-data.json'), 'utf-8')).toContain('legacy')
  })

  it.each([
    'mio-data.json.sqlite-export.1.json',
    'profile-state.db.backup.1789999999999-00000000-0000-4000-8000-000000000000.db',
    'profile-state.db-wal',
    'profile-state.db-shm',
    'profile-state.db-journal',
    'profile-state.db.authority'
  ])('does not seed a stale mirror when %s exists without the database', async (artifact) => {
    writeFileSync(
      join(testState.dir, 'mio-data.json'),
      JSON.stringify({ settings: { theme: 'legacy' } }),
      'utf-8'
    )
    const profileDirectory = join(testState.dir, 'profiles', DEFAULT_LOCAL_MIO_PROFILE_ID)
    mkdirSync(profileDirectory, { recursive: true })
    writeFileSync(
      join(profileDirectory, artifact),
      JSON.stringify({ settings: { theme: 'migrated' } }),
      'utf-8'
    )

    const { ensureActiveMioProfile } = await loadProfileIndexStore()
    const activeProfile = ensureActiveMioProfile()

    expect(existsSync(activeProfile.dataFile)).toBe(false)
    expect(readFileSync(join(testState.dir, 'mio-data.json'), 'utf-8')).toContain('legacy')
  })

  it('publishes a profile only after initialization without losing concurrent creations', async () => {
    const store = await loadProfileIndexStore()
    const first = await store.createLocalMioProfile(
      { name: 'First' },
      testState.dir,
      async (id) => {
        const second = await store.createLocalMioProfile({ name: 'Second' }, testState.dir)
        expect(second.profiles.some((profile) => profile.id === id)).toBe(false)
      }
    )
    expect(first.profiles.slice(-2).map((profile) => profile.name)).toEqual(['Second', 'First'])
  })

  it('keeps a saved cloud profile and session when initialization fails', async () => {
    const { createCloudLinkedMioProfileRecord } = await import('./cloud-auth/profile-cloud-index')
    const failure = new Error('setup failed')
    let savedProfileId = ''

    await expect(
      createCloudLinkedMioProfileRecord(
        {
          cloudProfileId: 'cloud-work',
          userId: 'user-work',
          email: 'work@example.com',
          linkedAt: 1
        },
        { name: 'Work' },
        testState.dir,
        (profileId) => {
          savedProfileId = profileId
        },
        () => {
          throw failure
        }
      )
    ).rejects.toBe(failure)

    const { readProfileIndex } = await loadProfileIndexStore()
    const index = readProfileIndex(join(testState.dir, 'mio-profile-index.json'))
    if (!index) {
      throw new Error('Expected the published profile index to be readable')
    }
    const published = index.profiles.find((profile) => profile.id === savedProfileId)
    expect(savedProfileId).not.toBe('')
    expect(published?.kind).toBe('cloud-linked')
    expect(published?.cloud?.cloudProfileId).toBe('cloud-work')
  })

  it('supersedes a sign-in still in flight before the switch is published', async () => {
    const { createLocalMioProfile, setActiveMioProfile } = await loadProfileIndexStore()
    const attempts = await import('./cloud-auth/profile-cloud-connect-attempts')
    const created = await createLocalMioProfile({ name: 'Work' })
    const attempt = attempts.beginCloudConnectAttempt()

    setActiveMioProfile(created.profile.id)

    expect(attempts.isCloudConnectAttemptSuperseded(attempt)).toBe(true)
  })

  const posixIt = process.platform === 'win32' ? it.skip : it
  posixIt('writes a fresh profile index when umask removes owner-write permission', async () => {
    const store = await loadProfileIndexStore()
    const indexPath = (await import('./profile-storage-paths')).getMioProfileIndexPath()
    const profile = createDefaultLocalMioProfile(1)
    const index: MioProfileIndex = {
      schemaVersion: MIO_PROFILE_INDEX_SCHEMA_VERSION,
      activeProfileId: profile.id,
      profiles: [profile]
    }
    const originalUmask = process.umask(0o200)

    try {
      expect(() => store.writeProfileIndex(indexPath, index)).not.toThrow()
    } finally {
      process.umask(originalUmask)
    }

    expect(readJson(indexPath)).toEqual(index)
  })

  it('retains the selected profile when only its backup index remains', async () => {
    const store = await loadProfileIndexStore()
    store.ensureActiveMioProfile()
    const created = await store.createLocalMioProfile({ name: 'Work' })
    store.setActiveMioProfile(created.profile.id)
    const indexPath = (await import('./profile-storage-paths')).getMioProfileIndexPath()
    renameSync(indexPath, `${indexPath}.bak`)

    expect((await store.readMioProfileListState()).activeProfileId).toBe(created.profile.id)
    expect(existsSync(indexPath)).toBe(false)
    expect(store.loadOrCreateProfileIndex(testState.dir).activeProfileId).toBe(created.profile.id)
    expect(store.ensureActiveMioProfile().profile.id).toBe(created.profile.id)
    expect(readJson(indexPath)).toMatchObject({ activeProfileId: created.profile.id })
  })

  it('rejects profile ids that are not safe path segments', async () => {
    const store = await loadProfileIndexStore()
    const indexPath = (await import('./profile-storage-paths')).getMioProfileIndexPath()
    const index: MioProfileIndex = {
      schemaVersion: MIO_PROFILE_INDEX_SCHEMA_VERSION,
      activeProfileId: '../../escape',
      profiles: [
        {
          id: '../../escape',
          name: 'Evil',
          avatar: { kind: 'initials', initials: 'E', color: 'neutral' },
          kind: 'local',
          createdAt: 1,
          updatedAt: 1,
          lastOpenedAt: 1
        }
      ]
    }
    mkdirSync(testState.dir, { recursive: true })
    writeFileSync(indexPath, JSON.stringify(index), 'utf-8')

    await expect(store.readMioProfileListState()).rejects.toThrow(
      'Could not read active profile index'
    )
    expect(() => store.ensureActiveMioProfile()).toThrow('Could not read active profile index')
    expect(readJson(indexPath)).toEqual(index)
  })

  it('replaces a hard-linked backup without mutating the unrelated inode', async () => {
    const store = await loadProfileIndexStore()
    const indexPath = (await import('./profile-storage-paths')).getMioProfileIndexPath()
    const first = createDefaultLocalMioProfile(1)
    const firstIndex: MioProfileIndex = {
      schemaVersion: MIO_PROFILE_INDEX_SCHEMA_VERSION,
      activeProfileId: first.id,
      profiles: [first]
    }
    store.writeProfileIndex(indexPath, firstIndex)

    const unrelated = join(testState.dir, 'unrelated.json')
    writeFileSync(unrelated, '{"preserve":true}', 'utf-8')
    linkSync(unrelated, `${indexPath}.bak`)

    const second = { ...first, name: 'Updated' }
    const secondIndex: MioProfileIndex = { ...firstIndex, profiles: [second] }
    store.writeProfileIndex(indexPath, secondIndex)

    expect(readFileSync(unrelated, 'utf-8')).toBe('{"preserve":true}')
    expect(readJson(`${indexPath}.bak`)).toEqual(firstIndex)
    expect(readJson(indexPath)).toEqual(secondIndex)
  })
})
