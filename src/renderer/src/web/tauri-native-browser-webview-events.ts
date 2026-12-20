export function dispatchElementEvent(
  page: { element: HTMLDivElement },
  eventType: string,
  properties: Record<string, unknown> = {}
): void {
  const event = new Event(eventType)
  for (const [key, value] of Object.entries(properties)) {
    Object.defineProperty(event, key, { configurable: true, enumerable: true, value })
  }
  page.element.dispatchEvent(event)
}
