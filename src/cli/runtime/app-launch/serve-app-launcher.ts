import { delimiter, dirname, isAbsolute, join, relative } from 'node:path'
import { RuntimeClientError } from '../connection/types'
import { resolveLaunchUserDataPath } from '../profile/launch-user-data-path'
import { appImageEphemeralRootOf } from '../../../shared/desktop-distribution/appimage/appimage-ephemeral-root'
import { isRunnableCommand } from '../../../shared/shell/command-resolution/cli-fs-reads'

/** A remote server’s Node-based CLI cannot start a local app server. */
export function canStartMioServer(env: NodeJS.ProcessEnv): boolean {
  const override = env.MIO_APP_EXECUTABLE
  return (
    (typeof override === 'string' && override.trim().length > 0) || env.ELECTRON_RUN_AS_NODE === '1'
  )
}

const NOT_AN_APP_CLI =
  "This `mio` command isn't running from an installed Mio app. On a host Mio reaches over SSH, it belongs to that connection's server and can't start one of its own."

export function serverOnlyServeMessage(): string {
  return `${NOT_AN_APP_CLI} Install the Mio app on this machine and run \`mio serve\` from a plain login shell, or set MIO_APP_EXECUTABLE to the Mio app executable.`
}

function serverOnlyServiceInstallMessage(): string {
  const name = 'mio'
  return `Could not find the installed Mio app's \`${name}\` command on PATH. ${NOT_AN_APP_CLI} Install the Mio app on this machine, then run \`${name} serve service install\` from a plain login shell so the service uses the app's own profile, or pass --command <absolute path to the app's ${name}>.`
}

function isVersionScopedDir(dir: string, userData: string): boolean {
  const inside = relative(userData, dir)
  return (
    inside === '' ||
    (!inside.startsWith('..') && !isAbsolute(inside)) ||
    dir.includes('miod-artifacts') ||
    appImageEphemeralRootOf(dir) !== null
  )
}

/** PATH for a persisted service: entries tied to one Mio version or AppImage launch are gone by its next start. */
export function resolveServicePath(env: NodeJS.ProcessEnv): string {
  const userData = resolveLaunchUserDataPath(env)
  const durable = (env.PATH ?? '')
    .split(delimiter)
    .filter((dir) => isAbsolute(dir) && !isVersionScopedDir(dir, userData))
  return durable.length > 0 ? durable.join(delimiter) : '/usr/bin:/bin'
}

/** The stable launcher on PATH: a version-specific executable would vanish with the next update. */
export function resolveServiceCommand(
  explicit: string | null,
  deps: { platform: NodeJS.Platform; env: NodeJS.ProcessEnv }
): string {
  const isExecutable = (path: string): boolean => isRunnableCommand(deps.platform, path)
  const userData = resolveLaunchUserDataPath(deps.env)
  if (explicit) {
    if (!isAbsolute(explicit) || !isExecutable(explicit)) {
      throw new RuntimeClientError(
        'invalid_argument',
        `--command must be an absolute path to an executable file: ${explicit}`
      )
    }
    if (isVersionScopedDir(dirname(explicit), userData)) {
      throw new RuntimeClientError(
        'invalid_argument',
        `--command points at a launcher tied to one Mio version, which the next update replaces: ${explicit}. Pass the installed Mio app's \`mio\` instead.`
      )
    }
    return explicit
  }
  const name = 'mio'
  for (const dir of (deps.env.PATH ?? '').split(delimiter).filter(isAbsolute)) {
    // Profile and AppImage launchers point at files that disappear with an update.
    if (!isVersionScopedDir(dir, userData) && isExecutable(join(dir, name))) {
      return join(dir, name)
    }
  }
  throw new RuntimeClientError(
    'cli_not_found',
    canStartMioServer(deps.env)
      ? `Could not find the \`${name}\` command on PATH. Install it from Mio Settings, or pass --command <absolute path>.`
      : serverOnlyServiceInstallMessage()
  )
}
