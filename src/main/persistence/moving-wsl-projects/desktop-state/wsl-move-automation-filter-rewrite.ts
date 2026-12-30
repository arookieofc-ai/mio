import type { PersistedAutomationHostFilter } from '../../../../shared/automations/ownership/automation-host-filter'
import { hostStableKey } from '../../../../shared/automations/ownership/automation-owner-key'

const DESKTOP_SELF_HOST_KEY = hostStableKey({
  authority: { kind: 'desktop' },
  selector: { kind: 'self' }
})

export function wslMoveAutomationHostFilterUpdate(
  filter: PersistedAutomationHostFilter | undefined,
  movedAutomationCount: number
): PersistedAutomationHostFilter | null {
  return movedAutomationCount > 0 &&
    filter?.kind === 'host' &&
    filter.hostKey === DESKTOP_SELF_HOST_KEY
    ? { kind: 'all' }
    : null
}
