import { delimiter, isAbsolute } from 'node:path'
import { runCliFsReadsAsync } from '../../../shared/shell/command-resolution/cli-fs-reads'
import {
  executableCommandLookup,
  pathEnvRelativeTo
} from '../../../shared/shell/command-resolution/node-cli-command-resolution'
import { isWindowsOnlyAgentCommand } from '../../codex-cli/windows-only-agent-cli'

/** An ACP probe can list only when its resolved program exists on this host. */
export async function acpProbeProgramMissing(
  command: string,
  env: Record<string, string>,
  cwd: string
): Promise<boolean> {
  if (isWindowsOnlyAgentCommand(command)) {
    return true
  }
  if (isAbsolute(command) || /[\\/]/.test(command)) {
    return false
  }
  const pathValue = env.PATH ?? env.Path
  const hasRelativePath = (pathValue?.split(delimiter) ?? []).some((entry) => {
    const trimmed = entry.trim().replace(/^"(.*)"$/, '$1')
    return trimmed !== '' && !isAbsolute(trimmed)
  })
  if (!hasRelativePath) {
    return true
  }
  return (
    (await runCliFsReadsAsync(
      executableCommandLookup(command, {
        pathEnv: pathEnvRelativeTo(pathValue, cwd),
        homePath: env.HOME ?? env.USERPROFILE ?? cwd
      })
    )) === null
  )
}
