const LEADING_DATE = /^(\d{4})-(\d{2})-(\d{2})/

/** UTC midnight of a leading YYYY-MM-DD, null for an impossible date, or undefined with no prefix. */
export function readLeadingUtcCalendarDate(text: string): number | null | undefined {
  const match = LEADING_DATE.exec(text)
  if (!match) {
    return undefined
  }
  const year = Number(match[1])
  const month = Number(match[2]) - 1
  const day = Number(match[3])
  const timestamp = Date.UTC(year, month, day)
  const read = new Date(timestamp)
  // Reject overflow and years 0–99, which Date.UTC maps into the 1900s.
  return read.getUTCFullYear() !== year || read.getUTCMonth() !== month || read.getUTCDate() !== day
    ? null
    : timestamp
}

/** Text without a YYYY-MM-DD prefix is not an impossible date. */
export function hasImpossibleLeadingDate(text: string): boolean {
  return readLeadingUtcCalendarDate(text) === null
}
