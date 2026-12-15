import { describe, expect, it } from 'vitest'
import { PaneStartStatuses } from '../surface/pane-start-statuses'
import { RestoredPaneStarter, type RestoredPaneTrigger } from './restored-pane-start'

const pane = { worktreeId: 'wt', tabId: 'tab', leafId: '11111111-1111-4111-8111-111111111111' }
const paneKey = `${pane.tabId}:${pane.leafId}`

describe('RestoredPaneStarter stale sleeping status on a live pane', () => {
  it('clears sleeping status instead of spawning again when the bound terminal is live', async () => {
    const statuses = new PaneStartStatuses(() => {})
    statuses.set(paneKey, { status: 'sleeping' })
    const starts: RestoredPaneTrigger[] = []
    const starter = new RestoredPaneStarter({
      boundPtyId: () => 'pty-live',
      isLive: (id) => id === 'pty-live',
      starting: () => statuses.set(paneKey, { status: 'starting' }),
      clearStatus: () => statuses.clear(paneKey),
      start: async (_pane, _plan, trigger) => {
        starts.push(trigger)
        return { id: 'pty-new' }
      }
    })

    await expect(starter.ensureStarted(pane)).resolves.toEqual({ id: 'pty-live' })
    expect(starts).toEqual([])
    expect(statuses.peek(paneKey)).toBeNull()
  })
})
