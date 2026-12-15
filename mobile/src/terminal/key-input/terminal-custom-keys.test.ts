import { expect, it, vi } from 'vitest'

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

import { loadCustomKeys, type CustomKey } from './terminal-custom-keys'

it('loads legacy modified Enter keys with their terminal encodings', async () => {
  const saved: CustomKey[] = [
    { id: 'ctrl', label: 'Ctrl+Enter', bytes: '\r', enter: true },
    { id: 'alt', label: 'Alt+Enter', bytes: '\x1b\r', enter: true },
    { id: 'plain', label: 'Enter', bytes: '\r', enter: true }
  ]
  stored.set('mio:custom-accessory-keys', JSON.stringify(saved))

  expect(await loadCustomKeys()).toEqual([
    { id: 'ctrl', label: 'Ctrl+Enter', bytes: '\x1b[13;5u', enter: true },
    { id: 'alt', label: 'Alt+Enter', bytes: '\x1b[13;3u', enter: true },
    { id: 'plain', label: 'Enter', bytes: '\r', enter: true }
  ])
})
