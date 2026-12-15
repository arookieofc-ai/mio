import { journalRetirementDesktopOwnsProfile } from './journal-legacy-retirement-desktop'

/**
 * Whether this build deletes the old journal once the proof shows the store holds all of it. Fixed
 * per build: nothing downloaded and no timer changes it, so changing it takes a new release.
 */
export const LEGACY_JOURNAL_RETIREMENT_DELETES = false

/** Even a deleting build removes the original only for the desktop launcher owning this profile. */
export function legacyJournalRetirementDeletes(directory: string): boolean {
  return LEGACY_JOURNAL_RETIREMENT_DELETES && journalRetirementDesktopOwnsProfile(directory)
}
