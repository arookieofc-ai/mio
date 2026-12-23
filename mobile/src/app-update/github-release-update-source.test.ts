import { expect, it } from 'vitest'
import { createGithubReleaseUpdateSource } from './github-release-update-source'

it('offers only the APK matching the stable release when upgrading a legacy GitHub install', async () => {
  const url =
    'https://github.com/arookieofc-ai/mio/releases/download/v1.4.247/Mio_1.4.247_android.apk'
  const assets = [
    { name: 'Mio_1.4.247_android.apk.sha256', browser_download_url: `${url}.sha256` },
    { name: 'Mio_1.4.246_android.apk', browser_download_url: url.replaceAll('247', '246') },
    { name: 'Mio_1.4.247_android.apk', browser_download_url: 'https://example.org/other.apk' }
  ]
  const source = createGithubReleaseUpdateSource(async (input) => {
    if (input !== 'https://api.github.com/repos/arookieofc-ai/mio/releases/latest') {
      return Response.json([])
    }
    return Response.json({ tag_name: 'v1.4.247', draft: false, prerelease: false, assets })
  })
  const { signal } = new AbortController()
  await expect(source.check('0.0.80', signal)).rejects.toThrow()
  assets.push({ name: 'Mio_1.4.247_android.apk', browser_download_url: url })
  await expect(source.check('0.0.80', signal)).resolves.toEqual({
    kind: 'available',
    version: '1.4.247',
    url
  })
  await expect(source.check('1.4.247', signal)).resolves.toEqual({ kind: 'current' })
})
