const MIO_JOURNAL_SESSION_MARKER = '#mio-journal:'

export function buildMioJournalSessionPath(dbPath: string, mioSessionId: string): string {
  return `${dbPath}${MIO_JOURNAL_SESSION_MARKER}${mioSessionId}`
}

export function splitMioJournalSessionPath(
  filePath: string
): { dbPath: string; mioSessionId: string } | null {
  const index = filePath.lastIndexOf(MIO_JOURNAL_SESSION_MARKER)
  if (index <= 0) {
    return null
  }
  const dbPath = filePath.slice(0, index)
  const mioSessionId = filePath.slice(index + MIO_JOURNAL_SESSION_MARKER.length)
  if (
    !mioSessionId ||
    mioSessionId.includes('/') ||
    mioSessionId.includes('\\') ||
    mioSessionId.includes('#')
  ) {
    return null
  }
  return { dbPath, mioSessionId }
}

export function isMioJournalSessionPath(filePath: string): boolean {
  return splitMioJournalSessionPath(filePath) !== null
}
