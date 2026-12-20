import { homedir } from 'node:os'
import { readMagpieCodexLogins } from './magpie-codex-account-import'

async function main(): Promise<void> {
  const [operation, distro] = process.argv.slice(2)
  if (
    operation !== 'read' ||
    !distro ||
    process.env.WSL_DISTRO_NAME?.toLowerCase() !== distro.toLowerCase()
  ) {
    throw new Error('Invalid Magpie Codex account import request.')
  }
  const result = await readMagpieCodexLogins({
    platform: 'linux',
    homeDir: homedir()
  })
  process.stdout.write(JSON.stringify(result))
}

void main().catch(() => {
  console.error('Could not read Magpie Codex login accounts.')
  process.exitCode = 1
})
