import { expect, it } from 'vitest'
import { PaneStartStatuses, clearSleepingPanesForLivePty } from './pane-start-statuses'

const FIRST_PANE_KEY = 'tab-a:11111111-1111-4111-8111-111111111111'
const SECOND_PANE_KEY = 'tab-b:22222222-2222-4222-8222-222222222222'

function layout(tabId: string, leafId: string, ptyId: string) {
  return { terminalLayoutsByTabId: { [tabId]: { ptyIdsByLeafId: { [leafId]: ptyId } } } }
}

it('clears sleeping statuses only for the pane bound to the live pty in its host partition', () => {
  const statuses = new PaneStartStatuses(() => {})
  statuses.set(FIRST_PANE_KEY, { status: 'sleeping' })
  statuses.set(SECOND_PANE_KEY, { status: 'sleeping' })
  const sessions = new Map([
    ['local', layout('tab-a', '11111111-1111-4111-8111-111111111111', 'pty-1')],
    ['runtime:env', layout('tab-b', '22222222-2222-4222-8222-222222222222', 'pty-2')]
  ])
  const store = {
    getWorkspaceSessionHostIds: () => [...sessions.keys()],
    getWorkspaceSession: (hostId = 'local') => sessions.get(hostId) ?? null
  }

  clearSleepingPanesForLivePty(statuses, 'pty-2', store, 'local')
  expect(statuses.peek(SECOND_PANE_KEY)).toBeNull()
  expect(statuses.peek(FIRST_PANE_KEY)).toEqual({ status: 'sleeping' })

  statuses.set(FIRST_PANE_KEY, { status: 'starting' })
  clearSleepingPanesForLivePty(statuses, 'pty-1', store, 'local')
  expect(statuses.peek(FIRST_PANE_KEY)).toEqual({ status: 'starting' })
})
