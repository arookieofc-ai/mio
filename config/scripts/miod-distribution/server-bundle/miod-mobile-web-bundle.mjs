import { cpSync, existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import {
  MIOD_MOBILE_WEB_DIR,
  MIOD_MOBILE_WEB_MANIFEST,
  miodMobileWebAssetFilenames
} from '../../../../src/shared/remote-runtime/miod-distribution/miod-artifacts.ts'

const { MOBILE_WEB_BUNDLE_DIR, assertMobileWebBundleBuilt } = createRequire(import.meta.url)(
  '../../desktop-distribution/runtime-verification/verify-packaged-mobile-web-bundle.cjs'
)
const { assertNoDarkOutputOfOffSwitches } = createRequire(import.meta.url)(
  '../../../dark-build-switches.cjs'
)

// Require a fresh built page as beforePack does: an miod package without it cannot serve phones.
export function stageMiodMobileWebBundle(outputDir, bundleDir = MOBILE_WEB_BUNDLE_DIR) {
  // The release template refuses the variable itself.
  assertNoDarkOutputOfOffSwitches([bundleDir])
  assertMobileWebBundleBuilt(bundleDir)
  // The guard refuses unlisted files, so the tree is the manifest, its assets and catalogs, and a dark marker.
  cpSync(bundleDir, join(outputDir, ...MIOD_MOBILE_WEB_DIR.split('/')), { recursive: true })
}

export function readMiodMobileWebAssetFilenames(packageDir) {
  const manifestPath = join(packageDir, ...MIOD_MOBILE_WEB_MANIFEST.split('/'))
  if (!existsSync(manifestPath)) {
    return []
  }
  return miodMobileWebAssetFilenames(readFileSync(manifestPath, 'utf8'))
}
