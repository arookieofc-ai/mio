import { expect, it } from 'vitest'
import { newAutomationDraft } from './automation-draft'
import {
  draftEditsConflict,
  editsSinceSent,
  mergeReconciledDraft
} from './automation-create-reconcile'

it('keeps later edits when a retry and the first create share an idempotency key', () => {
  const first = { ...newAutomationDraft(), name: 'Nightly', prompt: 'A' }
  const retry = { ...first, name: 'Nightly ', prompt: 'B' }
  const current = { ...retry, prompt: 'A' }
  const saved = { ...first, prompt: 'B' }
  expect(editsSinceSent(current, retry, [first], saved)).toEqual({ prompt: 'A' })
  expect(editsSinceSent(retry, retry, [first], first)).toEqual({ prompt: 'B' })
})

it('keeps independent unsaved changes but never combines a new target with a prior approval', () => {
  const saved = { ...newAutomationDraft(), setupId: 'one' }
  const existing = { name: 'local', setupTrustHash: 'approved-on-one' }
  const change = { setupId: 'two' }
  expect(draftEditsConflict(existing, { prompt: 'new' }, saved)).toBe(false)
  expect(draftEditsConflict(existing, change, saved)).toBe(true)
  const merged = mergeReconciledDraft(saved, existing, change)
  expect(merged.name).toBe('local')
  expect(merged.setupId).toBe('two')
  expect(merged.setupTrustHash).toBeUndefined()
})
