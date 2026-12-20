export async function consumeDeliveryLookup(
  prepared: unknown,
  trackStart: <T>(start: Promise<T>) => Promise<T>,
  woke: () => void
): Promise<boolean> {
  if (!prepared || typeof prepared !== 'object' || !('lookup' in prepared)) {
    return false
  }
  const lookup = prepared.lookup
  if (!(lookup instanceof Promise)) {
    return false
  }
  await trackStart(lookup)
  woke()
  return true
}
