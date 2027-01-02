import type { RuntimeGitCommands } from './mio-runtime-git'

export type RuntimeGitCommandSurface = RuntimeGitCommands

export function installRuntimeGitCommandSurface(
  target: RuntimeGitCommandSurface,
  commands: RuntimeGitCommands
): void {
  Object.assign(target, commands)
}
