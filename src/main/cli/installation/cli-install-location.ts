import { homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { getAppEnvironment } from '../../../shared/app-lifecycle/app-environment'
import type { CliInstallStatus } from '../../../shared/cli/cli-install-types'
import {
  hasAppImagePathEnvironment,
  resolveAppImageRuntimeIdentityAsync
} from '../../updater/linux-package/appimage-runtime-identity'
import {
  getAppImageCacheRootPath,
  resolveAppImageExtractedRoot,
  type AppImageExtractionOptions
} from '../appimage/appimage-extracted-root'
import { resolveGenerationStableLauncherPath } from '../appimage/appimage-generation-stable-launcher'
import {
  getBundledLauncherPath,
  LINUX_CLI_COMMAND_NAME
} from '../packaged-assets/bundled-cli-launcher-path'
import { DEFAULT_MAC_COMMAND_PATH, DEV_COMMAND_NAME } from './cli-install-constants'
import { ensureDevLauncher } from '../launchers/cli-dev-launcher'
import type { CliInstallerOptions, InstallSpec } from './cli-installer-contracts'
import {
  isExecutableFile,
  samePathEntry,
  splitPathEntries,
  uniquePathEntries
} from '../command-paths/cli-install-path-format'
import { runMacPrivilegedCommand, writeWindowsUserPath } from './cli-privileged-processes'
import { isSameDirectoryEntry } from './cli-command-filesystem-transaction'
import {
  invalidateWindowsUserPathRegistryCache,
  readFreshWindowsUserPathRegistry,
  readWindowsUserPathRegistry,
  type WindowsUserPathReadResult
} from '../command-paths/windows-user-path-registry'
import { pathExists } from '../../filesystem/path-exists'

type ResolvedAppImageRuntime = {
  appImagePath: string | null
  hasUnverifiedAppImageRuntime: boolean
}

export abstract class CliInstallLocation {
  protected abstract inspectSymlink(
    commandPath: string,
    launcherPath: string
  ): Promise<CliInstallStatus>
  protected abstract isLinuxAppImage(): Promise<boolean>

  protected readonly platform: NodeJS.Platform
  protected readonly isPackaged: boolean
  protected readonly userDataPath: string
  protected readonly resourcesPath: string
  protected readonly execPathValue: string
  protected readonly appPathValue: string
  protected readonly launcherPathOverride: string | null
  protected readonly homePath: string
  protected readonly localAppDataPath: string
  protected readonly processPathEnv: string | null
  protected readonly commandPathOverride: string | null
  private readonly candidateMacCommandPath: string
  private resolvedMacCommandPath: string | null = null
  protected readonly privilegedRunner: (command: string) => Promise<void>
  protected readonly userPathReader: () => Promise<WindowsUserPathReadResult>
  protected readonly userPathMutationReader: () => Promise<WindowsUserPathReadResult>
  protected readonly userPathWriter: (value: string) => Promise<void>
  protected readonly userPathCacheInvalidator: () => void
  protected readonly windowsEnvironment: NodeJS.ProcessEnv
  private readonly explicitAppImagePath: string | null | undefined
  private appImageRuntimePromise: Promise<ResolvedAppImageRuntime> | null = null
  protected readonly appImageCacheRootPath: string
  protected readonly appImageExtractRunner?: (appImagePath: string, cwd: string) => Promise<void>
  protected readonly appImageDeadlineAt?: number

  protected get commandName(): string {
    if (!this.isPackaged && !this.commandPathOverride) {
      // Why: development builds must not claim the production shell command.
      return DEV_COMMAND_NAME
    }
    return this.platform === 'linux' ? LINUX_CLI_COMMAND_NAME : 'mio'
  }

  constructor(options: CliInstallerOptions = {}) {
    const appEnvironment = getAppEnvironment()
    this.platform = options.platform ?? process.platform
    this.isPackaged = options.isPackaged ?? appEnvironment.isPackaged()
    this.userDataPath = options.userDataPath ?? appEnvironment.getPath('userData')
    // Node/Tauri does not define Electron's resourcesPath; the server bundle is its equivalent.
    this.resourcesPath =
      options.resourcesPath ?? process.resourcesPath ?? appEnvironment.getAppPath()
    this.execPathValue = options.execPath ?? process.execPath
    this.appPathValue = options.appPath ?? appEnvironment.getAppPath()
    this.launcherPathOverride =
      options.launcherPathOverride ?? appEnvironment.getCliLauncherPath?.() ?? null
    this.homePath = options.homePath ?? homedir()
    this.localAppDataPath =
      options.localAppDataPath ??
      process.env.LOCALAPPDATA ??
      join(this.homePath, 'AppData', 'Local')
    this.processPathEnv = options.processPathEnv ?? process.env.PATH ?? process.env.Path ?? null
    this.commandPathOverride =
      options.commandPathOverride ?? process.env.MIO_CLI_INSTALL_PATH ?? null
    this.candidateMacCommandPath = options.defaultMacCommandPath ?? DEFAULT_MAC_COMMAND_PATH
    this.privilegedRunner = options.privilegedRunner ?? runMacPrivilegedCommand
    this.userPathReader = options.userPathReader ?? readWindowsUserPathRegistry
    this.userPathMutationReader =
      options.userPathMutationReader ?? options.userPathReader ?? readFreshWindowsUserPathRegistry
    this.userPathWriter = options.userPathWriter ?? ((value) => writeWindowsUserPath(value))
    this.userPathCacheInvalidator =
      options.userPathCacheInvalidator ?? invalidateWindowsUserPathRegistryCache
    this.windowsEnvironment = options.windowsEnvironment ?? process.env
    this.explicitAppImagePath = Object.hasOwn(options, 'appImagePath')
      ? (options.appImagePath ?? null)
      : undefined
    this.appImageCacheRootPath =
      options.appImageCacheRootPath ?? getAppImageCacheRootPath(this.homePath)
    this.appImageExtractRunner = options.appImageExtractRunner
    this.appImageDeadlineAt = options.appImageDeadlineAt
  }

  protected resolveAppImageRuntime(): Promise<ResolvedAppImageRuntime> {
    this.appImageRuntimePromise ??= this.computeAppImageRuntime()
    return this.appImageRuntimePromise
  }

  private async computeAppImageRuntime(): Promise<ResolvedAppImageRuntime> {
    if (this.platform !== 'linux' || !this.isPackaged) {
      return { appImagePath: null, hasUnverifiedAppImageRuntime: false }
    }
    if (this.explicitAppImagePath !== undefined) {
      return { appImagePath: this.explicitAppImagePath, hasUnverifiedAppImageRuntime: false }
    }
    const runtimeAppImageIdentity = await resolveAppImageRuntimeIdentityAsync({
      platform: this.platform,
      execPath: this.execPathValue,
      resourcesPath: this.resourcesPath
    })
    return {
      appImagePath: runtimeAppImageIdentity?.appImagePath ?? null,
      hasUnverifiedAppImageRuntime: hasAppImagePathEnvironment() && !runtimeAppImageIdentity
    }
  }

  protected async resolveInstallSpec(): Promise<InstallSpec | null> {
    const commandPath = await this.resolveCommandPath()
    if (!commandPath) {
      return null
    }

    if (this.platform === 'darwin' || this.platform === 'linux') {
      return {
        commandPath,
        installMethod: 'symlink'
      }
    }

    if (this.platform === 'win32') {
      return {
        commandPath,
        installMethod: 'wrapper'
      }
    }

    return null
  }

  protected async resolveActiveInstallSpec(
    defaultSpec: InstallSpec,
    launcherPath: string
  ): Promise<InstallSpec> {
    if (
      this.commandPathOverride ||
      this.platform !== 'darwin' ||
      defaultSpec.installMethod !== 'symlink'
    ) {
      return defaultSpec
    }

    const activeCommandPath = await this.findActivePathCommand(
      launcherPath,
      defaultSpec.commandPath
    )
    return activeCommandPath
      ? {
          commandPath: activeCommandPath,
          installMethod: defaultSpec.installMethod
        }
      : defaultSpec
  }

  protected async findActivePathCommand(
    launcherPath: string,
    defaultCommandPath: string
  ): Promise<string | null> {
    let reachedDefaultCommandPath = false
    for (const commandPath of this.getPathCommandCandidates(defaultCommandPath)) {
      const isDefaultCommandPath = samePathEntry(this.platform, commandPath, defaultCommandPath)
      reachedDefaultCommandPath ||= isDefaultCommandPath

      if (!(await isExecutableFile(commandPath))) {
        continue
      }
      // Mio terminals put the launcher's own dir first on PATH.
      if (await isSameDirectoryEntry(commandPath, launcherPath)) {
        continue
      }

      const status = await this.inspectSymlink(commandPath, launcherPath)
      if (status.state !== 'not_installed') {
        if (reachedDefaultCommandPath && !isDefaultCommandPath && status.state === 'conflict') {
          // Installing in the empty default slot can shadow this command without replacing it.
          continue
        }
        // Match shell PATH precedence, including conflicts that shadow Mio.
        return commandPath
      }
    }
    return null
  }

  protected getPathCommandCandidates(defaultCommandPath: string): string[] {
    const commandName = basename(defaultCommandPath)
    const pathCandidates = splitPathEntries(this.platform, this.processPathEnv ?? '').map((entry) =>
      join(entry, commandName)
    )
    return uniquePathEntries(this.platform, pathCandidates)
  }

  protected async resolveCommandPath(): Promise<string | null> {
    if (this.commandPathOverride) {
      return this.commandPathOverride
    }

    if (!this.isPackaged) {
      if (this.platform === 'darwin') {
        return `/usr/local/bin/${DEV_COMMAND_NAME}`
      }
      if (this.platform === 'linux') {
        return join(this.homePath, '.local', 'bin', DEV_COMMAND_NAME)
      }
      if (this.platform === 'win32') {
        return join(this.localAppDataPath, 'Programs', 'Mio Dev', 'bin', `${DEV_COMMAND_NAME}.cmd`)
      }
    }

    if (this.platform === 'darwin') {
      if (this.resolvedMacCommandPath === null) {
        // Resolve once for hot status reads; Apple Silicon Macs may lack /usr/local/bin.
        this.resolvedMacCommandPath = (await pathExists(dirname(this.candidateMacCommandPath)))
          ? this.candidateMacCommandPath
          : join(this.homePath, '.local', 'bin', 'mio')
      }
      return this.resolvedMacCommandPath
    }

    if (this.platform === 'linux') {
      // Linux registration stays user-scoped; it has no privileged global install flow.
      return join(this.homePath, '.local', 'bin', LINUX_CLI_COMMAND_NAME)
    }

    if (this.platform === 'win32') {
      // The headless launcher reads its config from beside the user-data copy.
      return this.launcherPathOverride ?? getBundledLauncherPath(this.platform, this.resourcesPath)
    }

    return null
  }

  protected async resolveLauncherPath(): Promise<string | null> {
    if (!['darwin', 'linux', 'win32'].includes(this.platform)) {
      return null
    }

    const { appImagePath, hasUnverifiedAppImageRuntime } = await this.resolveAppImageRuntime()
    if (hasUnverifiedAppImageRuntime) {
      return null
    }

    if (this.launcherPathOverride) {
      return (await pathExists(this.launcherPathOverride)) ? this.launcherPathOverride : null
    }

    if (await this.isLinuxAppImage()) {
      if (!appImagePath || !(await pathExists(appImagePath))) {
        return null
      }
      const extractionOptions = await this.appImageExtractionOptions()
      return extractionOptions
        ? ((await resolveAppImageExtractedRoot(extractionOptions))?.stableLauncherPath ?? null)
        : null
    }

    if (this.isPackaged) {
      const stableLauncher =
        this.platform === 'linux'
          ? await resolveGenerationStableLauncherPath(this.resourcesPath)
          : null
      if (stableLauncher) {
        return stableLauncher
      }
      const bundledPath = getBundledLauncherPath(this.platform, this.resourcesPath)
      return bundledPath && (await pathExists(bundledPath)) ? bundledPath : null
    }

    return ensureDevLauncher({
      platform: this.platform,
      userDataPath: this.userDataPath,
      execPath: this.execPathValue,
      cliEntryPath: join(this.appPathValue, 'out', 'cli', 'index.js'),
      commandName: this.commandName
    })
  }

  protected async appImageExtractionOptions(): Promise<AppImageExtractionOptions | null> {
    const { appImagePath } = await this.resolveAppImageRuntime()
    return appImagePath
      ? {
          appImagePath,
          ...(this.explicitAppImagePath === undefined
            ? {
                runtimeIdentity: {
                  platform: this.platform,
                  execPath: this.execPathValue,
                  resourcesPath: this.resourcesPath
                }
              }
            : {}),
          cacheRootPath: this.appImageCacheRootPath,
          runExtract: this.appImageExtractRunner,
          deadlineAt: this.appImageDeadlineAt
        }
      : null
  }
}
