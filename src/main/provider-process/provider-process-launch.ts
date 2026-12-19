import { removeAppImageRuntimeEnv } from '../pty/shell-startup/appimage-terminal-env'

/** Windows env names are case-insensitive, so an overlay's `Path` must remove an inherited `PATH`. */
export function deleteEnvKeys(env: NodeJS.ProcessEnv, keys: readonly string[]): void {
  if (process.platform === 'win32') {
    const upper = new Set(keys.map((key) => key.toUpperCase()))
    for (const key of Object.keys(env)) {
      if (upper.has(key.toUpperCase())) {
        delete env[key]
      }
    }
    return
  }
  for (const key of keys) {
    delete env[key]
  }
}

export type ProviderProcessLaunch = {
  command: string
  args: string[]
  /** Workspace directory used by the provider process itself. */
  cwd?: string
  /** Overlay on the inherited environment. */
  env?: Record<string, string>
  /** Keys stripped after the overlay. */
  envToDelete?: readonly string[]
}

export function resolveProviderChildEnv(
  launch: Pick<ProviderProcessLaunch, 'env' | 'envToDelete'>,
  baseEnv: NodeJS.ProcessEnv
): NodeJS.ProcessEnv {
  const childEnv: NodeJS.ProcessEnv = { ...baseEnv }
  // Windows children keep only the first alias, so an inherited `PATH` would shadow an overlaid `Path`.
  deleteEnvKeys(childEnv, [...Object.keys(launch.env ?? {}), ...(launch.envToDelete ?? [])])
  Object.assign(childEnv, launch.env)
  removeAppImageRuntimeEnv(childEnv)
  for (const key of launch.envToDelete ?? []) {
    delete childEnv[key]
  }
  return childEnv
}
