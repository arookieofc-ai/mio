import { stat } from 'node:fs/promises'
import { join } from 'node:path'
import { isDefinitiveAbsence } from '../../../../shared/errors/definitive-filesystem-absence'
import {
  agentSessionAccountHome,
  type AgentSessionAccountHome
} from '../../../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import { fileStatSignature } from '../../../filesystem/file-stat-signature'
import { launchAccountFencedError } from '../../../native-chat/agent-session-wire/providers/structured-agent-session-adapter-errors'
import { getSystemCodexHomePath } from '../../configuration/homes/codex-home-paths'
import { codexAuthIdentityCurrent, codexReplayAuthEpochForHome } from './codex-auth-epoch'
import { CODEX_STRUCTURED_AGENT } from './codex-structured-agent-definition'

// Only the original in-process object can authorize reuse of a prepared launch.
const identities = new WeakMap<
  AgentSessionAccountHome,
  { cwd: string; generation: string; current: () => Promise<boolean> }
>()

export function codexReplayGeneration(account: AgentSessionAccountHome): string {
  const identity = identities.get(account)
  if (!identity) {
    throw launchAccountFencedError()
  }
  return identity.generation
}

async function version(path: string) {
  try {
    const file = await stat(path, { bigint: true })
    return file.isFile() ? fileStatSignature(file) : null
  } catch (error) {
    return isDefinitiveAbsence(error) ? 'absent' : null
  }
}

export async function codexReplayAccount(path: string | null, cwd: string | undefined) {
  if (!path || !cwd) {
    return undefined
  }
  const epoch = codexReplayAuthEpochForHome(path)
  const files = [
    join(path, 'auth.json'),
    ...Array.from(new Set([path, getSystemCodexHomePath()])).flatMap((home) => [
      join(home, 'config.toml'),
      join(home, 'hooks.json')
    ])
  ]
  const versions = await Promise.all(files.map(version))
  if (
    versions[0] === 'absent' ||
    versions.includes(null) ||
    !codexAuthIdentityCurrent(path, epoch)
  ) {
    return undefined
  }
  const account = agentSessionAccountHome(CODEX_STRUCTURED_AGENT, path)
  identities.set(account, {
    cwd,
    generation: JSON.stringify([epoch, ...versions]),
    async current() {
      const latest = await Promise.all(files.map(version))
      return (
        codexAuthIdentityCurrent(path, epoch) && latest.every((value, i) => value === versions[i])
      )
    }
  })
  return account
}

export async function assertCodexReplayAccount(
  account: AgentSessionAccountHome,
  path: string | null,
  cwd: string | undefined
) {
  const identity = identities.get(account)
  if (
    !identity ||
    !('path' in account) ||
    path !== account.path ||
    cwd !== identity.cwd ||
    !(await identity.current())
  ) {
    throw launchAccountFencedError()
  }
}
