import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PageDeviceStore } from '../mobile-web-shell/bridge/page-storage/page-device-store'
import type { MobileAutomation } from './automation-reply-schema'

const baseAutomation: MobileAutomation = {
  id: 'auto-1',
  name: 'Daily summary',
  prompt: 'Summarize recent updates',
  agentId: 'codex',
  projectId: 'proj-1',
  workspaceMode: 'existing',
  workspaceId: 'ws-1',
  enabled: true,
  timezone: 'UTC',
  rrule: '0 9 * * 1-5',
  dtstart: 1_700_000_000_000,
  nextRunAt: 1_700_000_000_000,
  baseBranch: null,
  reuseSession: false,
  precheck: null,
  missedRunGraceMinutes: 0
}

function createMemoryDeviceStore() {
  const rows = new Map<string, string>()
  let readsUnavailable = false
  const store: PageDeviceStore = {
    available: () => true,
    async read(table, keys) {
      if (readsUnavailable) {
        return { status: 'unavailable' }
      }
      return {
        status: 'ok',
        values: keys.map((key) => rows.get(`${table}:${key}`) ?? null)
      }
    },
    async write(table, ops) {
      for (const op of ops) {
        const fullKey = `${table}:${op.key}`
        if (op.value === null) {
          rows.delete(fullKey)
        } else {
          rows.set(fullKey, op.value)
        }
      }
      return { written: true }
    }
  }
  return {
    store,
    rows,
    setReadsUnavailable(unavailable: boolean) {
      readsUnavailable = unavailable
    }
  }
}

async function bootFreshPage(store: PageDeviceStore | null) {
  vi.resetModules()
  const storage = await import('../mobile-web-shell/bridge/page-storage/page-device-store')
  storage.publishPageDeviceStore(store)
  const kept = await import('./bot-automation-kept-text')
  const fields = await import('../drafts/durable-draft-fields')
  return { kept, fields, storage }
}

describe('bot-automation-kept-text durable draft invariants', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(async () => {
    const storage = await import('../mobile-web-shell/bridge/page-storage/page-device-store')
    storage.publishPageDeviceStore(null)
    vi.useRealTimers()
  })

  it('isolates drafts by host and automation, persists across restart, immediately writes cleared fields, and clears on discard', async () => {
    const backing = createMemoryDeviceStore()
    let page = await bootFreshPage(backing.store)

    const keyHostA = page.kept.botAutomationTextKey('host-a', 'auto-1')
    const keyHostB = page.kept.botAutomationTextKey('host-b', 'auto-1')
    expect(keyHostA).not.toBe(keyHostB)

    expect(await page.kept.loadBotAutomationText(keyHostA)).toBe(true)
    expect(await page.kept.loadBotAutomationText(keyHostB)).toBe(true)

    page.kept.keepBotAutomationText(keyHostA, baseAutomation, {
      name: '  Morning brief  ',
      prompt: 'Check overnight failures'
    })
    page.kept.keepBotAutomationText(keyHostB, baseAutomation, { name: 'Host B draft' })

    await vi.advanceTimersByTimeAsync(300)

    // Cold restart: fresh module state reads both rows back from the device store without mixing hosts.
    page = await bootFreshPage(backing.store)
    expect(await page.kept.loadBotAutomationText(keyHostA)).toBe(true)
    expect(await page.kept.loadBotAutomationText(keyHostB)).toBe(true)

    expect(page.kept.keptBotAutomationText(keyHostA, baseAutomation)).toEqual({
      name: 'Morning brief',
      prompt: 'Check overnight failures'
    })
    expect(page.kept.keptBotAutomationText(keyHostB, baseAutomation)).toEqual({
      name: 'Host B draft'
    })

    // Once the server holds the kept name, reopening immediately clears name in the store while keeping prompt.
    const serverWithName = { ...baseAutomation, name: 'Morning brief' }
    page.kept.keptBotAutomationText(keyHostA, serverWithName)
    await vi.advanceTimersByTimeAsync(0)

    page = await bootFreshPage(backing.store)
    expect(await page.kept.loadBotAutomationText(keyHostA)).toBe(true)
    expect(page.kept.keptBotAutomationText(keyHostA, serverWithName)).toEqual({
      prompt: 'Check overnight failures'
    })

    // Explicit discard immediately removes the draft row so it does not return after restart.
    page.kept.forgetBotAutomationText(keyHostA)
    await vi.advanceTimersByTimeAsync(0)

    page = await bootFreshPage(backing.store)
    expect(await page.kept.loadBotAutomationText(keyHostA)).toBe(true)
    expect(page.kept.keptBotAutomationText(keyHostA, serverWithName)).toEqual({})
    expect(await page.kept.loadBotAutomationText(keyHostB)).toBe(true)
    expect(page.kept.keptBotAutomationText(keyHostB, baseAutomation)).toEqual({
      name: 'Host B draft'
    })
  })

  it('keeps an unread stored prompt intact when only name is edited and saved while reads fail', async () => {
    const backing = createMemoryDeviceStore()
    let page = await bootFreshPage(backing.store)
    const key = page.kept.botAutomationTextKey('host-a', 'auto-unread')

    expect(await page.kept.loadBotAutomationText(key)).toBe(true)
    page.kept.keepBotAutomationText(key, baseAutomation, {
      name: 'Stale stored name',
      prompt: 'Unread kept prompt'
    })
    await vi.advanceTimersByTimeAsync(300)

    // Cold restart with store reads temporarily unavailable.
    backing.setReadsUnavailable(true)
    page = await bootFreshPage(backing.store)
    expect(await page.kept.loadBotAutomationText(key)).toBe(false)
    expect(page.kept.keptBotAutomationText(key, baseAutomation)).toEqual({})

    // User edits and saves only name; prompt was not sent and must not be marked touched/cleared.
    page.kept.keepBotAutomationText(key, baseAutomation, { name: 'Saved name' })
    page.kept.forgetBotAutomationText(key, { name: 'Saved name' })

    // Store becomes readable again and the queued retry flushes.
    backing.setReadsUnavailable(false)
    await vi.advanceTimersByTimeAsync(11_000)

    page = await bootFreshPage(backing.store)
    const afterNameSave = { ...baseAutomation, name: 'Saved name' }
    expect(await page.kept.loadBotAutomationText(key)).toBe(true)
    expect(page.kept.keptBotAutomationText(key, afterNameSave)).toEqual({
      prompt: 'Unread kept prompt'
    })
  })

  it('preserves newer typed or unread text when a late save finishes, and blocks reopen until save settles', async () => {
    const backing = createMemoryDeviceStore()
    let page = await bootFreshPage(backing.store)
    const key = page.kept.botAutomationTextKey('host-a', 'auto-late')

    expect(await page.kept.loadBotAutomationText(key)).toBe(true)
    page.kept.keepBotAutomationText(key, baseAutomation, { name: 'Version 1', prompt: 'Prompt 1' })

    let resumed = false
    const endSave = page.kept.startBotAutomationSave(key)
    const waiting = page.kept.runningBotAutomationSave(key).then(() => {
      resumed = true
    })
    await Promise.resolve()
    expect(resumed).toBe(false)

    // Newer name typed before the earlier save finishes.
    page.kept.keepBotAutomationText(key, baseAutomation, { name: 'Version 2' })
    page.kept.forgetBotAutomationText(key, { name: 'Version 1', prompt: 'Prompt 1' })
    endSave()
    await waiting
    expect(resumed).toBe(true)
    await vi.advanceTimersByTimeAsync(0)

    page = await bootFreshPage(backing.store)
    expect(await page.kept.loadBotAutomationText(key)).toBe(true)
    expect(page.kept.keptBotAutomationText(key, baseAutomation)).toEqual({ name: 'Version 2' })

    // Cold restart with reads failing: a stale save completion must not wipe unread stored text.
    backing.setReadsUnavailable(true)
    page = await bootFreshPage(backing.store)
    expect(await page.kept.loadBotAutomationText(key)).toBe(false)
    page.kept.forgetBotAutomationText(key, { name: 'Version 1' })

    backing.setReadsUnavailable(false)
    await vi.advanceTimersByTimeAsync(11_000)

    page = await bootFreshPage(backing.store)
    expect(await page.kept.loadBotAutomationText(key)).toBe(true)
    expect(page.kept.keptBotAutomationText(key, baseAutomation)).toEqual({ name: 'Version 2' })
  })
})
