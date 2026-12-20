import type { BrowserWorkspaceProfiles } from '../../runtime/browser/commands/browser-command-contracts'
import { isManagedBrowserProfileOf } from '../../../shared/browser/profiles/browser-profile-scope'
import { randomUUID } from 'node:crypto'
import { runKeyedSerializedOperation } from '../../../shared/concurrency/keyed-serialized-operations'
import { isRecord } from '../../../shared/validation/is-record'
import { BrowserError } from '../../browser/browser-error'

const profileOperations = new Set([
  'browserProfileList',
  'browserProfileCreate',
  'browserProfileDelete',
  'browserProfileSetDefault',
  'browserProfileEnsureManaged'
])

// Tauri owns the metadata file. Serialize CLI operations over its existing launcher channel.
const pending = new Map<string, Promise<void>>()

function requestProfiles(method: string, params?: unknown): Promise<Record<string, unknown>> {
  return runKeyedSerializedOperation(
    pending,
    'desktop',
    () =>
      new Promise<Record<string, unknown>>((resolve, reject) => {
        const id = randomUUID()
        const cleanup = (): void => {
          clearTimeout(timer)
          process.off('message', receive)
          process.off('disconnect', unavailable)
        }
        const unavailable = (): void => {
          cleanup()
          reject(
            new BrowserError('browser_unavailable', 'Desktop browser profiles are unavailable.')
          )
        }
        const receive = (frame: unknown): void => {
          if (
            !isRecord(frame) ||
            frame.type !== 'mio_desktop_browser_profile_reply' ||
            frame.id !== id
          ) {
            return
          }
          cleanup()
          const result = frame.result
          if (!isRecord(result) || result.error === 'browser_error') {
            reject(new BrowserError('browser_error', 'Could not save browser profile settings.'))
          } else if (result.error === 'invalid_argument') {
            reject(new BrowserError('invalid_argument', 'Browser profile was not found.'))
          } else {
            resolve(result)
          }
        }
        const timer = setTimeout(unavailable, 10_000)
        if (!process.connected || !process.send) {
          unavailable()
          return
        }
        process.on('message', receive)
        process.once('disconnect', unavailable)
        try {
          process.send(
            { type: 'mio_desktop_browser_profile_request', id, request: { method, params } },
            (error: Error | null) => {
              if (error) {
                unavailable()
              }
            }
          )
        } catch {
          unavailable()
        }
      })
  )
}

export function tauriBrowserProfileCommand(
  method: string,
  runtimeId: string
): ((params?: unknown) => Promise<Record<string, unknown>>) | undefined {
  if (!profileOperations.has(method)) {
    return undefined
  }
  return async (params?: unknown) => {
    const result = await requestProfiles(
      method,
      method === 'browserProfileList' ? undefined : params
    )
    return method === 'browserProfileList' ? { ...result, executorRuntimeId: runtimeId } : result
  }
}

export async function resolveTauriBrowserProfileId(
  profileId?: string,
  preferences?: BrowserWorkspaceProfiles
): Promise<string> {
  if (profileId === 'default') {
    return profileId
  }
  const { profiles, defaultProfileId } = await requestProfiles('browserProfileList')
  if (!Array.isArray(profiles)) {
    throw new BrowserError('browser_error', 'Desktop browser profiles are unavailable.')
  }
  const has = (id: string): boolean =>
    profiles.some((profile: unknown) => isRecord(profile) && profile.id === id)
  if (profileId !== undefined) {
    if (!has(profileId)) {
      throw new BrowserError('invalid_argument', 'Browser profile was not found.')
    }
    return profileId
  }
  const { repoProfileId, managed } = preferences ?? {}
  if (repoProfileId && has(repoProfileId)) {
    return repoProfileId
  }
  if (managed) {
    const existing: unknown = profiles.find((profile) =>
      isManagedBrowserProfileOf(profile, managed.owner)
    )
    if (isRecord(existing) && typeof existing.id === 'string') {
      return existing.id
    }
    const { profile } = await requestProfiles('browserProfileEnsureManaged', managed)
    if (!isRecord(profile) || typeof profile.id !== 'string') {
      throw new BrowserError('browser_error', 'Could not save the managed browser profile.')
    }
    return profile.id
  }
  return typeof defaultProfileId === 'string' && has(defaultProfileId)
    ? defaultProfileId
    : 'default'
}
