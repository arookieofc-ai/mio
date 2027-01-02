import type { MigrationUnsupportedPtyEntry } from '../../../shared/agent-status/contracts/agent-status-ipc-payload'

const entriesByPtyId = new Map<string, MigrationUnsupportedPtyEntry>()
let persistenceListener: ((entries: MigrationUnsupportedPtyEntry[]) => void) | null = null

export function getMigrationUnsupportedPtySnapshot(): MigrationUnsupportedPtyEntry[] {
  return [...entriesByPtyId.values()]
}

export function setMigrationUnsupportedPtyPersistenceListener(
  nextListener: ((entries: MigrationUnsupportedPtyEntry[]) => void) | null
): void {
  persistenceListener = nextListener
}

export function setMigrationUnsupportedPty(entry: MigrationUnsupportedPtyEntry): void {
  entriesByPtyId.set(entry.ptyId, entry)
  persistenceListener?.(getMigrationUnsupportedPtySnapshot())
}

export function clearMigrationUnsupportedPty(ptyId: string): void {
  if (!entriesByPtyId.delete(ptyId)) {
    return
  }
  persistenceListener?.(getMigrationUnsupportedPtySnapshot())
}
