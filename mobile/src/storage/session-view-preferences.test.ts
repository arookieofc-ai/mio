import { beforeEach, expect, it, vi } from 'vitest'

const stored = vi.hoisted(() => new Map<string, string>())

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: vi.fn(async (key: string) => stored.get(key) ?? null),
    setItem: vi.fn(async (key: string, value: string) => {
      stored.set(key, value)
    }),
    removeItem: vi.fn(async (key: string) => {
      stored.delete(key)
    })
  }
}))

import {
  DEFAULT_SESSION_VIEW_KEY,
  NEW_AGENT_SURFACE_KEY,
  loadDefaultSessionView,
  loadNewAgentSurface,
  loadSettingsDefaultSessionView,
  saveDefaultSessionView,
  saveNewAgentSurface,
  saveSettingsDefaultSessionView
} from './session-view-preferences'

beforeEach(() => {
  stored.clear()
  vi.clearAllMocks()
})

it('uses the launch pick in Settings and writes both preferences when Settings changes', async () => {
  stored.set(DEFAULT_SESSION_VIEW_KEY, 'chat')
  expect(await loadSettingsDefaultSessionView()).toBe('chat')

  stored.set(NEW_AGENT_SURFACE_KEY, 'terminal')
  expect(await loadSettingsDefaultSessionView()).toBe('terminal')

  await saveSettingsDefaultSessionView('chat')
  expect(stored.get(NEW_AGENT_SURFACE_KEY)).toBe('chat')
  expect(stored.get(DEFAULT_SESSION_VIEW_KEY)).toBe('chat')
  expect(await loadSettingsDefaultSessionView()).toBe('chat')
})

it('orders concurrent preference writes and makes reads wait for the latest one', async () => {
  const writes = [
    saveSettingsDefaultSessionView('chat'),
    saveNewAgentSurface('terminal'),
    saveDefaultSessionView('terminal')
  ]

  expect(await Promise.all([loadNewAgentSurface(), loadDefaultSessionView()])).toEqual([
    'terminal',
    'terminal'
  ])
  await Promise.all(writes)
  expect(stored.get(NEW_AGENT_SURFACE_KEY)).toBe('terminal')
  expect(stored.get(DEFAULT_SESSION_VIEW_KEY)).toBe('terminal')
})
