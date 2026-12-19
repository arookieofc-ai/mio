import { homedir } from 'node:os'
import { readMagpieApiProviders } from './magpie-api-provider-import'
import { ApiProvider } from '../../../shared/rpc-contract/accounts/opencode-provider-params'

async function main(): Promise<void> {
  const [operation, providerName, distro] = process.argv.slice(2)
  if (
    operation !== 'read' ||
    !distro ||
    process.env.WSL_DISTRO_NAME?.toLowerCase() !== distro.toLowerCase()
  ) {
    throw new Error('Invalid Magpie WSL import request.')
  }
  const provider = ApiProvider.parse(providerName)
  const result = await readMagpieApiProviders(provider, { platform: 'linux', homeDir: homedir() })
  process.stdout.write(JSON.stringify(result))
}

void main().catch(() => {
  console.error('Could not read Magpie providers in WSL.')
  process.exitCode = 1
})
