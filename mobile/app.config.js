const { readFileSync } = require('node:fs')
const { join } = require('node:path')

// Bare expo-notifications defaults to sandbox entitlements while non-dev push-token.ts reports production, silently losing TestFlight/App Store pushes.
// Derive APNs mode from release workflow env; Expo still supplies app.json, including Fastlane version/buildNumber rewrites, for everything else.
const APS_ENVIRONMENT =
  process.env.MIO_IOS_APS_ENVIRONMENT === 'production' ? 'production' : 'development'

// Expo prebuild and the embedded app.config must agree on the version of the bundled APK.
function androidReleaseVersion(tag, android) {
  if (!tag) {
    return {}
  }
  if (!/^[vV]\d+\.\d+\.\d+$/.test(tag)) {
    throw new Error(`Invalid Android release tag: ${tag}`)
  }
  const version = tag.slice(1)
  const [major, minor, patch] = version.split('.').map(Number)
  const versionCode = major * 10_000_000 + minor * 10_000 + patch
  if (minor >= 1000 || patch >= 10_000 || versionCode < 1 || versionCode > 2_100_000_000) {
    throw new Error(`Android versionCode out of range for ${tag}`)
  }
  return { version, android: { ...android, versionCode } }
}

module.exports = ({ config }) => ({
  ...config,
  ...androidReleaseVersion(process.env.MIO_ANDROID_RELEASE_TAG, config.android),
  extra: {
    ...config.extra,
    ...(process.env.MIO_ANDROID_PLAY_BUILD === 'true' && { androidReleaseChannel: 'play' }),
    upstreamLicense: readFileSync(join(__dirname, '..', 'LICENSE'), 'utf8')
  },
  // `expo run` installs a dev-client build cached for the current native fingerprint instead of
  // rebuilding; scripts/native-client.mjs populates the cache.
  buildCacheProvider: { plugin: './scripts/native-build-cache.cjs' },
  ios: {
    ...config.ios,
    entitlements: { ...config.ios?.entitlements, 'aps-environment': APS_ENVIRONMENT }
  },
  plugins: (config.plugins ?? []).map((plugin) =>
    plugin === 'expo-notifications'
      ? [
          'expo-notifications',
          {
            enableBackgroundRemoteNotifications: true,
            mode: APS_ENVIRONMENT,
            icon: './assets/notification-icon.png'
          }
        ]
      : plugin
  )
})
