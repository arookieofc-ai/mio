import type { RateLimitKnownError } from './rate-limit-user-facing-error-types'

export function exactError(key: string, message: string): RateLimitKnownError {
  return { test: message, key, fallback: message }
}
