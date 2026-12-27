import { expect, it } from 'vitest'
import { normalizeHostAccountPick, withMatchingHostPick } from './managed-account-types'

it('keeps only a host pick that still names the selected host account', () => {
  const pick = { id: 'work', by: 'person' as const, keep: true }
  expect(normalizeHostAccountPick(pick, 'work')).toEqual(pick)
  expect(normalizeHostAccountPick({ ...pick, id: 'personal' }, 'work')).toBeUndefined()
  expect(normalizeHostAccountPick({ ...pick, by: 'unknown' }, 'work')).toBeUndefined()
  expect(normalizeHostAccountPick({ ...pick, keep: false }, 'work')).toBeUndefined()
})

it('drops a persisted host pick when a selection update changes its host account', () => {
  const wsl = { Ubuntu: 'wsl-account' }
  const pick = { id: 'work', by: 'automatic' as const }
  expect(withMatchingHostPick('work', wsl, pick)).toEqual({ host: 'work', wsl, hostPick: pick })
  expect(withMatchingHostPick('personal', wsl, pick)).toEqual({ host: 'personal', wsl })
  expect(withMatchingHostPick(null, wsl, pick)).toEqual({ host: null, wsl })
})
