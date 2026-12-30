// How a bot's instructions name this app's Mio CLI, and how Look around reads that name back.
import { getAppEnvironment, hasAppEnvironment } from '../../shared/app-lifecycle/app-environment'
import type { AgentSessionRecord } from '../../shared/agent-session/lifecycle/agent-session-record'
import { MIO_CLI_SHELL_LAUNCHER } from '../../shared/cli/mio-cli-display-command'
import { LOCAL_EXECUTION_HOST_ID } from '../../shared/execution-host/execution-host'
import { thisAppMioCliLauncher } from '../cli/launchers/this-app-mio-cli-launcher'
import { BOT_CLI_PREFIX, PLAIN_WORD } from './bot-look-around-shell-syntax'

// Windows shells don't expand the launcher's form.
export const BOT_MIO_CLI = process.platform === 'win32' ? 'mio' : MIO_CLI_SHELL_LAUNCHER

export type BotSessionPlace = Partial<
  Pick<AgentSessionRecord['location'], 'executionHostId' | 'wslDistro'>
>

let resolved: { userDataPath: string; launcher: string } | undefined

function plainLauncherPath(): string | null {
  if (process.platform === 'win32' || !hasAppEnvironment()) {
    return null
  }
  return resolved?.userDataPath === getAppEnvironment().getPath('userData')
    ? resolved.launcher
    : null
}

/** Codex's command rules can't split a line whose program is quoted or expanded, so its local
 *  sessions get the plain path when there is one. */
export async function botMioCliCommand(
  agent: string | undefined,
  place: BotSessionPlace | undefined
): Promise<string> {
  if (
    agent !== 'codex' ||
    place?.executionHostId !== LOCAL_EXECUTION_HOST_ID ||
    place.wslDistro ||
    process.platform === 'win32' ||
    !hasAppEnvironment()
  ) {
    return BOT_MIO_CLI
  }
  const userDataPath = getAppEnvironment().getPath('userData')
  const launcher = await thisAppMioCliLauncher(userDataPath).catch(() => null)
  if (!launcher?.startsWith('/') || !PLAIN_WORD.test(launcher)) {
    return BOT_MIO_CLI
  }
  resolved = { userDataPath, launcher }
  return launcher
}

/** `command` with either name a bot is given for this app's CLI read as `mio`. Any other path,
 *  however like the launcher's, stays as written. */
export function withBareMioName(command: string): string {
  if (command.startsWith(BOT_CLI_PREFIX)) {
    return `mio ${command.slice(BOT_CLI_PREFIX.length)}`
  }
  const launcher = plainLauncherPath()
  return launcher && command.startsWith(`${launcher} `)
    ? `mio${command.slice(launcher.length)}`
    : command
}
