import { homedir } from 'node:os'
import type { AgentCliUpdateAgent } from '../../shared/agent-launch/installation/agent-cli-update'
import { PrioritySemaphore } from '../../shared/concurrency/priority-semaphore'
import { agentCliUpdateDefinition } from './agent-cli-update-agents'
import type { OwnAgentCli } from './agent-cli-own-install'
import {
  invalidateAgentCliVersionCache,
  readAgentCliVersion
} from '../agent-launch/preflight/agent-cli-version-probe'
import { BACKGROUND_PROBE_NO_INSTALL_ENV } from '../lib/background-probe-no-install-env'
import { agentModelCatalogInputStamp } from '../native-chat/agent-model-catalog/agent-model-catalog-input-stamp'

// An unread version (e.g. a slow first start) is asked again after this, not on every check.
const UNREAD_RETRY_MS = 10 * 60_000
// Each --version starts a full CLI runtime (often Node); a dozen at once spikes memory and CPU.
const versionReads = new PrioritySemaphore(3)
const versions = new Map<string, { stamp: string; version: string | null; at: number }>()

export function forgetInstalledVersion(program: string): void {
  versions.delete(program)
  invalidateAgentCliVersionCache()
}

/**
 * Runs --version only when the installed file changed, or when an unread version (any version with
 * `recheck`) is due again. A failed recheck keeps the version it last read.
 */
export async function installedVersion(
  agent: AgentCliUpdateAgent,
  cli: OwnAgentCli,
  recheck = false
): Promise<string | null> {
  const input = {
    program: cli.program,
    prefixArgs: cli.version.prefixArgs,
    cwd: homedir(),
    env: { ...cli.version.env, ...BACKGROUND_PROBE_NO_INSTALL_ENV }
  }
  const stamp = await agentModelCatalogInputStamp({
    command: cli.program,
    cwd: input.cwd,
    env: cli.env
  })
  const { parseVersion } = agentCliUpdateDefinition(agent)
  const known = versions.get(cli.program)
  const unchanged = known?.stamp === stamp
  if (unchanged && ((known.version && !recheck) || Date.now() - known.at < UNREAD_RETRY_MS)) {
    return known.version
  }
  const release = await versionReads.acquire(0)
  let read: Awaited<ReturnType<typeof readAgentCliVersion>>
  try {
    read = parseVersion
      ? await readAgentCliVersion(input, parseVersion)
      : await readAgentCliVersion(input)
  } finally {
    release()
  }
  // Hermes' --version can outlast the probe while it checks for updates itself.
  const version = read.version ?? (unchanged ? known.version : null)
  versions.set(cli.program, { stamp, version, at: Date.now() })
  return version
}
