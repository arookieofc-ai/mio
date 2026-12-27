import { findLatestAndroidApk } from '../app-update/github-release-update-source'
import { GITHUB_RELEASES_URL } from '../app-update/release-links'
import { openExternalLink } from '../platform/external-links/external-link'

export { GOOGLE_PLAY_URL as NEW_APP_PLAY_URL } from '../app-update/release-links'

const LOOKUP_TIMEOUT_MS = 10_000

async function newAppDownloadUrl(): Promise<string> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), LOOKUP_TIMEOUT_MS)
  try {
    const apk = await findLatestAndroidApk((input, init) => fetch(input, init), controller.signal)
    return apk.url
  } catch {
    return GITHUB_RELEASES_URL
  } finally {
    clearTimeout(timer)
  }
}

/** Opens the newest new-app APK so the browser downloads it, or the releases page when none is found. */
export async function openNewAppDownload(): Promise<boolean> {
  return openExternalLink(await newAppDownloadUrl())
}
