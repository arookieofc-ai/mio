import * as z from 'zod'
import { compareAppVersions } from '../../../src/shared/app-lifecycle/identity/app-version'
import type { AppUpdateCheckResult, AppUpdateSource } from './app-update-source'
import { isNewerReleaseVersion } from './app-update-source'
import { GITHUB_RELEASES_URL, GITHUB_REPO_API } from './release-links'

// Independently signed builds use their own tags, even when sideloaded.
export const PLAY_ANDROID_RELEASE_TAG_PREFIX = 'android-v'
export const RETIRED_ANDROID_RELEASE_TAG_PREFIX = 'mobile-android-v'
// Probe bounded older candidates: workflow tags before APK build, so failed build can leave unpublished tag.
const MAX_RELEASE_PROBES = 3

type Fetch = typeof fetch

const tagRefsSchema = z.array(z.looseObject({ ref: z.string() }))
const stableReleaseSchema = z.object({
  draft: z.literal(false),
  prerelease: z.literal(false),
  tag_name: z.string().regex(/^[vV]\d+\.\d+\.\d+$/),
  assets: z.array(z.object({ name: z.string(), browser_download_url: z.string() }))
})
const installableReleaseSchema = z.object({
  draft: z.literal(false),
  html_url: z.string(),
  assets: z.array(z.object({ name: z.string() }))
})

export async function findLatestAndroidApk(fetchImpl: Fetch, signal: AbortSignal) {
  const reply = await fetchImpl(`${GITHUB_REPO_API}/releases/latest`, { signal })
  if (!reply.ok) {
    throw new Error(`release HTTP ${reply.status}`)
  }
  const release = stableReleaseSchema.parse(await reply.json())
  const version = release.tag_name.slice(1)
  const name = `Mio_${version}_android.apk`
  const url = `${GITHUB_RELEASES_URL}/download/${release.tag_name}/${name}`
  if (!release.assets.some((asset) => asset.name === name && asset.browser_download_url === url)) {
    throw new Error(`Missing Android APK for ${release.tag_name}`)
  }
  return { version, url }
}

/** Versions named by the tag refs GitHub returns for the prefix. */
function parseTagVersions(refs: unknown, tagPrefix: string): string[] {
  const prefix = `refs/tags/${tagPrefix}`
  return tagRefsSchema
    .parse(refs)
    .filter(({ ref }) => ref.startsWith(prefix))
    .map(({ ref }) => ref.slice(prefix.length))
    .filter((version) => !version.endsWith('+github'))
}

/** The newest published release under the tag prefix that carries an APK, or null. */
async function findNewestInstallableRelease(
  fetchImpl: Fetch,
  tagPrefix: string,
  signal: AbortSignal,
  installedVersion: string
) {
  const refsReply = await fetchImpl(`${GITHUB_REPO_API}/git/matching-refs/tags/${tagPrefix}`, {
    signal
  })
  if (!refsReply.ok) {
    throw new Error(`tag refs HTTP ${refsReply.status}`)
  }
  const candidates = parseTagVersions(await refsReply.json(), tagPrefix)
    .filter((version) => isNewerReleaseVersion(version, installedVersion))
    .sort((left, right) => compareAppVersions(right, left))
    .slice(0, MAX_RELEASE_PROBES)
  for (const version of candidates) {
    const releaseReply = await fetchImpl(
      `${GITHUB_REPO_API}/releases/tags/${encodeURIComponent(`${tagPrefix}${version}`)}`,
      { signal }
    )
    if (releaseReply.status === 404) {
      continue
    }
    if (!releaseReply.ok) {
      throw new Error(`release HTTP ${releaseReply.status}`)
    }
    const release = installableReleaseSchema.safeParse(await releaseReply.json())
    if (release.success && release.data.assets.some((asset) => asset.name.endsWith('.apk'))) {
      return { version, url: release.data.html_url }
    }
  }
  return null
}

export function createGithubReleaseUpdateSource(
  fetchImpl: Fetch,
  tagPrefix?: string
): AppUpdateSource {
  return {
    async check(installedVersion, signal): Promise<AppUpdateCheckResult> {
      if (!tagPrefix) {
        const apk = await findLatestAndroidApk(fetchImpl, signal)
        return isNewerReleaseVersion(apk.version, installedVersion)
          ? { kind: 'available', ...apk }
          : { kind: 'current' }
      }
      const release = await findNewestInstallableRelease(
        fetchImpl,
        tagPrefix,
        signal,
        installedVersion
      )
      return release ? { kind: 'available', ...release } : { kind: 'current' }
    }
  }
}
