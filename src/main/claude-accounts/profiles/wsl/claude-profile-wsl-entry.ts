import { rm } from 'node:fs/promises'
import { homedir } from 'node:os'
import { posix } from 'node:path'
import { isNativeApiHome } from '../../../providers/accounts/native-api-home'
import { ownsWslClaudeProfile } from './claude-profile-wsl-ownership'
import { wslClaudeProfile } from './claude-profile-wsl-paths'
import { provisionWslClaudeAccountProfile } from './claude-profile-wsl-provision'

// Runs inside a WSL distro on Mio's pinned Node.
async function main(): Promise<void> {
  const [userHome = '', distro = '', accountId = '', operation = 'setup'] = process.argv.slice(2)
  if (
    (operation !== 'setup' && operation !== 'prepare-api' && operation !== 'remove') ||
    userHome !== homedir() ||
    process.env.WSL_DISTRO_NAME?.toLowerCase() !== distro.toLowerCase()
  ) {
    throw new Error('The WSL user or distro changed. Try again.')
  }
  const { profile } = wslClaudeProfile(userHome, distro, accountId)
  const owned = await ownsWslClaudeProfile(profile)
  if (operation === 'remove') {
    if (owned) {
      // Retain the marker until private files have been removed, so cleanup is retryable.
      await rm(profile.home, { recursive: true, force: true })
      await rm(posix.dirname(profile.home), { recursive: true, force: true })
    }
    return
  }
  if (owned && (await isNativeApiHome(profile.home))) {
    return
  }
  const report = await provisionWslClaudeAccountProfile(
    userHome,
    distro,
    accountId,
    operation === 'prepare-api' ? 'api-key' : undefined
  )
  if (report.outcome !== 'prepared') {
    console.error(JSON.stringify(report))
    process.exitCode = 2
  } else if (report.warnings.length > 0) {
    process.stdout.write(JSON.stringify(report))
  }
}
void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 1
})
