import type { ChildProcess, SpawnOptions } from 'node:child_process'
import { spawnNativeProcess } from '@mio/process-host/native-process-spawn'
import { recordSubprocessSpawn } from '../../diagnostics/main-thread-churn-probe'
import { resolveGitCommand } from './host-routing/git-command-resolution'
import { untranslatedGitOutputEnv } from './git-environment/git-process-env'
import type { GitAdmissionTier } from '../../../shared/rpc-contract/source-control/git-admission-tier-params'
import { routeLocalGitOptions } from './host-routing/local-git-runtime-route'

export type GitSpawnOptions = SpawnOptions & {
  cwd: string
  wslDistro?: string
  /** Runs the host's Git even in a WSL-runtime project (local-git-runtime-route.ts); say why. */
  hostGit?: true
  admissionTier?: GitAdmissionTier
}

export function gitSpawn(args: string[], callerOptions: GitSpawnOptions): ChildProcess {
  const options = routeLocalGitOptions(callerOptions)
  const { wslDistro, admissionTier: _admissionTier, hostGit: _hostGit, ...spawnOptions } = options
  const resolved = resolveGitCommand(args, {
    cwd: options.cwd,
    ...(wslDistro ? { wslDistro } : {}),
    ...(spawnOptions.env ? { env: spawnOptions.env } : {})
  })
  return spawnNativeProcess(
    resolved.binary,
    resolved.args,
    {
      ...spawnOptions,
      env: untranslatedGitOutputEnv(spawnOptions.env ?? process.env),
      windowsHide: true,
      cwd: resolved.cwd
    },
    undefined,
    recordSubprocessSpawn
  )
}
