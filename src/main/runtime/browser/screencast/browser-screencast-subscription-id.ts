const PREFIX = 'browser-screencast:'

export function browserScreencastSubscriptionPageId(subscriptionId: string): string | null {
  const nonceStart = subscriptionId.lastIndexOf(':')
  if (!subscriptionId.startsWith(PREFIX) || nonceStart <= PREFIX.length) {
    return null
  }
  return subscriptionId.slice(PREFIX.length, nonceStart)
}
