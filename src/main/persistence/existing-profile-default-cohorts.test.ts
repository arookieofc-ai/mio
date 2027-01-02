import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { nativeChatMarksNewMessages } from '../../shared/native-chat/settings/native-chat-appearance-settings'
import {
  closeTestStores,
  createStore,
  dataFile,
  readPersistedState,
  testState,
  writeDataFile,
  writePersistedStateJson
} from './persistence-test-harness'
import { profileStateDatabaseFile } from '../../shared/mio-profiles/profile-state-storage-paths'
import {
  updateAgentHookSettingsFromProfileState,
  updateAgentHookSettingsInProfileState
} from './profile-state/offline-access/profile-state-offline-settings'
import { openProfileStateDatabase } from './profile-state/database/profile-state-database'
import { initializeNewMioProfileState } from '../mio-profiles/storage/new-profile-state'
import { getMioProfileDataFile } from '../mio-profiles/profile-storage-paths'

describe('existing-profile default cohorts', () => {
  beforeEach(() => {
    testState.dir = mkdtempSync(join(tmpdir(), 'mio-default-cohorts-'))
  })

  afterEach(async () => {
    await closeTestStores()
    rmSync(testState.dir, { recursive: true, force: true })
  })

  const legacyProfile = (settings: Record<string, unknown>) => ({
    schemaVersion: 1,
    repos: [],
    worktreeMeta: {},
    settings,
    ui: {},
    githubCache: { pr: {}, issue: {} },
    workspaceSession: {}
  })

  it('keeps a status bar selection saved on a fresh profile when the profile is reopened', async () => {
    const store = createStore()
    store.updateUI({ statusBarItems: ['claude', 'ssh'] })
    await store.flushAsync()
    await closeTestStores()
    expect(createStore().getUI().statusBarItems).toEqual(['claude', 'ssh'])
  })

  it('defaults on for a new profile, persists across restart, and keeps an opt-out', async () => {
    const store = createStore()
    expect(store.getSettings().experimentalAppRail).toBe(true)
    await store.flushAsync()
    await closeTestStores()

    const reopened = createStore()
    expect(reopened.getSettings().experimentalAppRail).toBe(true)
    reopened.updateSettings({ experimentalAppRail: false })
    await reopened.flushAsync()
    await closeTestStores()

    const afterOptOut = createStore()
    expect(afterOptOut.getSettings().experimentalAppRail).toBe(false)
  })

  it('stays off for an existing profile without a choice, keeps explicit opt-in, and enables telemetry-only secondary profiles', async () => {
    writeDataFile(legacyProfile({ theme: 'dark' }))
    const existing = createStore()
    expect(existing.getSettings().experimentalAppRail).toBe(false)
    await existing.flushAsync()
    await closeTestStores()
    expect(createStore().getSettings().experimentalAppRail).toBe(false)
    await closeTestStores()

    writeDataFile(legacyProfile({ experimentalAppRail: true }))
    expect(createStore().getSettings().experimentalAppRail).toBe(true)
    await closeTestStores()

    writeDataFile({
      settings: {
        telemetry: {
          optedIn: true,
          existedBeforeTelemetryRelease: true,
          installId: 'install-1'
        }
      }
    })
    expect(createStore().getSettings().experimentalAppRail).toBe(true)
  })

  it('marks new chat messages only for existing profiles without a choice', async () => {
    const fresh = createStore()
    expect(nativeChatMarksNewMessages(fresh.getSettings())).toBe(false)
    await fresh.flushAsync()
    await closeTestStores()
    expect(nativeChatMarksNewMessages(createStore().getSettings())).toBe(false)
    await closeTestStores()

    writeDataFile(legacyProfile({ theme: 'dark' }))
    const existing = createStore()
    expect(nativeChatMarksNewMessages(existing.getSettings())).toBe(true)
    await existing.flushAsync()
    await closeTestStores()
    expect(nativeChatMarksNewMessages(createStore().getSettings())).toBe(true)
    await closeTestStores()

    writeDataFile(legacyProfile({ nativeChatMarkNewMessages: false }))
    expect(nativeChatMarksNewMessages(createStore().getSettings())).toBe(false)
  })

  it('keeps New messages on for an existing profile after an offline write that spreads defaults', async () => {
    writePersistedStateJson(dataFile(), JSON.stringify(legacyProfile({ theme: 'dark' })))
    updateAgentHookSettingsInProfileState(
      {
        dataFile: dataFile(),
        databaseFile: profileStateDatabaseFile(testState.dir),
        profileId: 'persistence-test'
      },
      true
    )
    const settings = createStore().getSettings()
    expect(settings.agentStatusHooksEnabled).toBe(true)
    expect(nativeChatMarksNewMessages(settings)).toBe(true)
  })

  it('starts New messages off for profiles created before their first load', async () => {
    initializeNewMioProfileState('created', undefined, testState.dir)
    expect(
      readPersistedState(getMioProfileDataFile('created', testState.dir), 'created').settings
        .nativeChatMarkNewMessages
    ).toBe(false)

    updateAgentHookSettingsFromProfileState(
      {
        dataFile: dataFile(),
        databaseFile: profileStateDatabaseFile(testState.dir),
        profileId: 'persistence-test'
      },
      true
    )
    expect(nativeChatMarksNewMessages(createStore().getSettings())).toBe(false)
  })

  it('starts Floating Workspace off and out of Settings for a new profile', async () => {
    const fresh = createStore()
    expect(fresh.getSettings().floatingTerminalEnabled).toBe(false)
    expect(fresh.getSettings().floatingWorkspaceInSettings).toBe(false)
    await fresh.flushAsync()
    await closeTestStores()

    const reopened = createStore()
    expect(reopened.getSettings().floatingTerminalEnabled).toBe(false)
    expect(reopened.getSettings().floatingWorkspaceInSettings).toBe(false)
  })

  it('keeps Floating Workspace on and in Settings for an existing profile, including an explicit off', async () => {
    writeDataFile(legacyProfile({ theme: 'dark' }))
    const existing = createStore()
    expect(existing.getSettings().floatingTerminalEnabled).toBe(true)
    expect(existing.getSettings().floatingWorkspaceInSettings).toBe(true)
    await existing.flushAsync()
    await closeTestStores()
    expect(createStore().getSettings().floatingTerminalEnabled).toBe(true)
    await closeTestStores()

    writeDataFile(
      legacyProfile({ floatingTerminalEnabled: false, floatingTerminalDefaultedForAllUsers: true })
    )
    const optedOut = createStore()
    expect(optedOut.getSettings().floatingTerminalEnabled).toBe(false)
    expect(optedOut.getSettings().floatingWorkspaceInSettings).toBe(true)
  })

  it('keeps Floating Workspace on for an existing profile after an offline write that spreads defaults', async () => {
    writePersistedStateJson(dataFile(), JSON.stringify(legacyProfile({ theme: 'dark' })))
    updateAgentHookSettingsInProfileState(
      {
        dataFile: dataFile(),
        databaseFile: profileStateDatabaseFile(testState.dir),
        profileId: 'persistence-test'
      },
      true
    )
    const settings = createStore().getSettings()
    expect(settings.floatingTerminalEnabled).toBe(true)
    expect(settings.floatingWorkspaceInSettings).toBe(true)
  })

  it('keeps Floating Workspace off for a profile created before its first load', async () => {
    updateAgentHookSettingsFromProfileState(
      {
        dataFile: dataFile(),
        databaseFile: profileStateDatabaseFile(testState.dir),
        profileId: 'persistence-test'
      },
      true
    )
    const settings = createStore().getSettings()
    expect(settings.floatingTerminalEnabled).toBe(false)
    expect(settings.floatingWorkspaceInSettings).toBe(false)
  })

  it('keeps Floating Workspace off for an empty SQLite profile before its first write', () => {
    const databaseFile = profileStateDatabaseFile(testState.dir)
    const opened = openProfileStateDatabase(databaseFile, 'persistence-test')
    opened.db.close()
    updateAgentHookSettingsInProfileState(
      {
        dataFile: dataFile(),
        databaseFile,
        profileId: 'persistence-test'
      },
      true
    )
    const settings = createStore().getSettings()
    expect(settings.floatingTerminalEnabled).toBe(false)
    expect(settings.floatingWorkspaceInSettings).toBe(false)
  })

  it('ignores renderer writes to the main-owned Floating Workspace cohort', async () => {
    const fresh = createStore()
    fresh.updateSettings({ floatingWorkspaceInSettings: true })
    expect(fresh.getSettings().floatingWorkspaceInSettings).toBe(false)
  })

  it('starts new desktop profiles in Chat while preserving existing, server, offline, and creator defaults', async () => {
    const fresh = createStore()
    expect(fresh.getSettings().agentDefaultSurface).toBe('chat')
    await fresh.flushAsync()
    await closeTestStores()
    const reopened = createStore()
    expect(reopened.getSettings().agentDefaultSurface).toBe('chat')
    reopened.updateSettings({ agentDefaultSurface: 'terminal' })
    await reopened.flushAsync()
    await closeTestStores()
    expect(createStore().getSettings().agentDefaultSurface).toBe('terminal')
    await closeTestStores()

    writeDataFile(legacyProfile({ theme: 'dark' }))
    expect(createStore().getSettings().agentDefaultSurface).toBe('terminal')
    await closeTestStores()

    writeDataFile({
      settings: {
        telemetry: {
          optedIn: true,
          existedBeforeTelemetryRelease: true,
          installId: 'install-1'
        }
      }
    })
    expect(createStore().getSettings().agentDefaultSurface).toBe('chat')
    await closeTestStores()

    const initialDir = testState.dir
    const serverDir = mkdtempSync(join(tmpdir(), 'mio-server-cohort-'))
    try {
      testState.dir = serverDir
      expect(createStore({ serverProfile: true }).getSettings().agentDefaultSurface).toBe(
        'terminal'
      )
      await closeTestStores()
    } finally {
      testState.dir = initialDir
      rmSync(serverDir, { recursive: true, force: true })
    }

    initializeNewMioProfileState('fresh-chat', undefined, testState.dir)
    expect(
      readPersistedState(getMioProfileDataFile('fresh-chat', testState.dir), 'fresh-chat').settings
        .agentDefaultSurface
    ).toBe('chat')
    initializeNewMioProfileState('inherited-terminal', undefined, testState.dir, {
      agentDefaultSurface: 'terminal'
    })
    expect(
      readPersistedState(
        getMioProfileDataFile('inherited-terminal', testState.dir),
        'inherited-terminal'
      ).settings.agentDefaultSurface
    ).toBe('terminal')

    const offlineDir = mkdtempSync(join(tmpdir(), 'mio-offline-cohort-'))
    try {
      testState.dir = offlineDir
      updateAgentHookSettingsFromProfileState(
        {
          dataFile: dataFile(),
          databaseFile: profileStateDatabaseFile(offlineDir),
          profileId: 'persistence-test'
        },
        true
      )
      expect(createStore().getSettings().agentDefaultSurface).toBe('terminal')
      await closeTestStores()
    } finally {
      testState.dir = initialDir
      rmSync(offlineDir, { recursive: true, force: true })
    }
  })
})
