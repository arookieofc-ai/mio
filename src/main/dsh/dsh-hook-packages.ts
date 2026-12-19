import { access, readdir } from 'node:fs/promises'
import { join } from 'node:path'

import { isDefinitiveAbsence } from '../../shared/errors/definitive-filesystem-absence'

/** The package Mio's patch row names; DSH imports it from each profile. */
export const DSH_HOOK_EXECUTOR_PACKAGE = '@deepseek-ai/dsh-hooks-claude-code'

/** The DSH engine ships every executor peer except the hook protocol, so profiles must carry both. */
const DSH_HOOK_PACKAGES = [DSH_HOOK_EXECUTOR_PACKAGE, '@deepseek-ai/dsh-hook-protocol'] as const

async function pathExists(path: string): Promise<boolean> {
  try {
    await access(path)
    return true
  } catch {
    return false
  }
}

/** Null when every DSH profile can load the row, or when DSH has not created a profile yet. */
export async function describeDshProfilesMissingHookPackages(
  dshHome: string
): Promise<string | null> {
  const profilesDir = join(dshHome, 'profiles')
  let entries: string[]
  try {
    entries = await readdir(profilesDir)
  } catch (error) {
    return isDefinitiveAbsence(error)
      ? null
      : `Could not read the DSH profiles directory ${profilesDir}`
  }
  const checked = await Promise.all(
    entries.map(async (profile) => {
      const profileDir = join(profilesDir, profile)
      if (!(await pathExists(join(profileDir, 'package.json')))) {
        return null
      }
      // DSH resolves the row only from the profile's own node_modules; a parent copy cannot reach engine peers.
      const availability = await Promise.all(
        DSH_HOOK_PACKAGES.map(async (pkg) => ({
          pkg,
          present: await pathExists(join(profileDir, 'node_modules', pkg, 'package.json'))
        }))
      )
      const missing = availability.filter(({ present }) => !present).map(({ pkg }) => pkg)
      return missing.length > 0 ? { profileDir, missing } : null
    })
  )
  const broken = checked.filter((entry) => entry !== null)
  if (broken.length === 0) {
    return null
  }
  const list = broken
    .map(({ profileDir, missing }) => `${profileDir} (missing ${missing.join(', ')})`)
    .join('; ')
  const install = DSH_HOOK_PACKAGES.map((pkg) => `${pkg}@<dsh version>`).join(' ')
  return `These DSH profiles cannot load Mio's hooks, so their sessions send no events to Mio: ${list}. Run \`pnpm add ${install}\` in each profile directory (npm latest is an older, incompatible line).`
}
