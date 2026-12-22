import { materializeOmpFreshConfig } from '../../../shared/agent-launch/startup/omp-fresh-config'
import { access, mkdir, readFile, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { getAppEnvironment } from '../../../shared/app-lifecycle/app-environment'
import { createHash } from 'node:crypto'
import {
  MIO_PI_AGENT_STATUS_EXTENSION_FILE,
  getPiAgentStatusExtensionSource
} from './agent-status/agent-status-extension-source'
import {
  MIO_PI_PREFILL_EXTENSION_FILE,
  getPiPrefillExtensionSource
} from './prefill-extension-source'
import { MIO_PI_EXTENSION_FILE, getPiTitlebarExtensionSource } from './titlebar-extension-source'
import { safeRemoveOverlay } from '../../pty/scrollback/overlay-mirror'
import { migrateLegacyOmpOverlayState } from './legacy-omp-overlay-migration'
import type { PiAgentKind } from '../../../shared/agent-launch/catalog/pi-agent-kind'

const PI_AGENT_SUBDIR = 'agent'
export const MIO_MANAGED_EXTENSION_MARKER = '@mio-managed-pi-extension'
const OMP_MANAGED_STATUS_EXTENSION_DIR = 'omp-managed-status-extension'

type ManagedExtensionWriteResult = 'written' | 'skipped-user-owned' | 'failed'

type PiManagedExtensionEnv = {
  extensionDir?: string
  sourceAgentDir: string
  statusExtensionPath?: string
}

type LegacyOverlayAgentKind = Exclude<PiAgentKind, 'prime-agent'>

// Retain old per-kind roots for upgrade cleanup.
const OVERLAY_ROOT_DIR_NAME: Record<LegacyOverlayAgentKind, string> = {
  pi: 'pi-agent-overlays',
  omp: 'omp-agent-overlays'
}

// Resolve by launched kind; disk-presence fallback would shadow the other agent's extensions.
const AGENT_HOME_DIR_NAME: Record<PiAgentKind, string> = {
  pi: '.pi',
  omp: '.omp',
  'prime-agent': '.prime'
}

export function getDefaultPiAgentDir(kind: PiAgentKind, configDirName: string | undefined): string {
  const root = kind === 'omp' ? configDirName || AGENT_HOME_DIR_NAME.omp : AGENT_HOME_DIR_NAME[kind]
  return join(homedir(), root, PI_AGENT_SUBDIR)
}

function toSafeOverlayDirName(ptyId: string): string {
  return createHash('sha256').update(ptyId).digest('hex').slice(0, 32)
}

export function withMioManagedExtensionMarker(source: string): string {
  return source.includes(MIO_MANAGED_EXTENSION_MARKER)
    ? source
    : `// ${MIO_MANAGED_EXTENSION_MARKER}\n${source}`
}

async function pathExists(path: string): Promise<boolean> {
  try {
    await access(path)
    return true
  } catch {
    return false
  }
}

export class PiTitlebarExtensionService {
  private getOverlayRoot(kind: LegacyOverlayAgentKind): string {
    return join(getAppEnvironment().getPath('userData'), OVERLAY_ROOT_DIR_NAME[kind])
  }

  private getSourceOverlayDir(sourceAgentDir: string, kind: LegacyOverlayAgentKind): string {
    // Rescue state from overlays used before managed extensions.
    return join(this.getOverlayRoot(kind), toSafeOverlayDirName(`source:${sourceAgentDir}`))
  }

  private getPtyOverlayDir(ptyId: string, kind: LegacyOverlayAgentKind): string {
    // Resolve old PTY-scoped paths for migration cleanup.
    return join(this.getOverlayRoot(kind), toSafeOverlayDirName(ptyId))
  }

  private getLegacyOverlayDir(ptyId: string, kind: LegacyOverlayAgentKind): string {
    return join(this.getOverlayRoot(kind), ptyId)
  }

  private async safeRemoveOverlay(overlayDir: string, kind: LegacyOverlayAgentKind): Promise<void> {
    await safeRemoveOverlay(overlayDir, this.getOverlayRoot(kind))
  }

  private async writeManagedExtension(
    path: string,
    source: string
  ): Promise<ManagedExtensionWriteResult> {
    let installed: string | undefined
    try {
      installed = await readFile(path, 'utf8')
    } catch {
      installed = undefined
    }
    if (installed === source) {
      return 'written'
    }
    if (installed !== undefined && !installed.includes(MIO_MANAGED_EXTENSION_MARKER)) {
      return 'skipped-user-owned'
    }

    try {
      await writeFile(path, source)
      return 'written'
    } catch {
      return 'failed'
    }
  }

  private async writeOmpFallbackStatusExtension(source: string): Promise<string | undefined> {
    const fallbackDir = join(
      getAppEnvironment().getPath('userData'),
      OMP_MANAGED_STATUS_EXTENSION_DIR
    )
    try {
      await mkdir(fallbackDir, { recursive: true })
    } catch {
      return undefined
    }

    const fallbackPath = join(fallbackDir, MIO_PI_AGENT_STATUS_EXTENSION_FILE)
    return (await this.writeManagedExtension(fallbackPath, source)) === 'written'
      ? fallbackPath
      : undefined
  }

  /** Refreshes Mio-owned extension files in a Pi agent dir; user-owned files with these names stay. */
  async installManagedExtensions(
    sourceAgentDir: string,
    kind: PiAgentKind,
    options?: { includeStatusExtension?: boolean }
  ): Promise<PiManagedExtensionEnv> {
    const includeStatusExtension = options?.includeStatusExtension !== false
    if (kind === 'prime-agent' && !includeStatusExtension) {
      return { sourceAgentDir }
    }
    const extensionsDir = join(sourceAgentDir, 'extensions')
    try {
      await mkdir(extensionsDir, { recursive: true })
    } catch {
      return { sourceAgentDir }
    }

    if (kind !== 'prime-agent') {
      await Promise.all([
        this.writeManagedExtension(
          join(extensionsDir, MIO_PI_EXTENSION_FILE),
          withMioManagedExtensionMarker(getPiTitlebarExtensionSource(kind))
        ),
        this.writeManagedExtension(
          join(extensionsDir, MIO_PI_PREFILL_EXTENSION_FILE),
          withMioManagedExtensionMarker(getPiPrefillExtensionSource(kind))
        )
      ])
    }
    if (!includeStatusExtension) {
      return {
        extensionDir: extensionsDir,
        sourceAgentDir
      }
    }
    const statusExtensionPath = join(extensionsDir, MIO_PI_AGENT_STATUS_EXTENSION_FILE)
    const statusSource = withMioManagedExtensionMarker(getPiAgentStatusExtensionSource(kind))
    const statusResult = await this.writeManagedExtension(statusExtensionPath, statusSource)

    return {
      extensionDir: extensionsDir,
      sourceAgentDir,
      statusExtensionPath:
        statusResult === 'written'
          ? statusExtensionPath
          : kind === 'omp'
            ? await this.writeOmpFallbackStatusExtension(statusSource)
            : undefined
    }
  }

  private async buildOmpFallbackStatusEnv(): Promise<Record<string, string>> {
    const source = withMioManagedExtensionMarker(getPiAgentStatusExtensionSource('omp'))
    const path = await this.writeOmpFallbackStatusExtension(source)
    return path ? { MIO_OMP_STATUS_EXTENSION: path } : {}
  }

  buildFreshOmpEnv(): Record<string, string> {
    return {
      MIO_OMP_FRESH_CONFIG: materializeOmpFreshConfig(
        join(getAppEnvironment().getPath('userData'), OMP_MANAGED_STATUS_EXTENSION_DIR)
      )
    }
  }

  async buildPtyEnv(
    ptyId: string,
    existingAgentDir: string | undefined,
    kind: PiAgentKind,
    options?: {
      materializeDefaultHome?: boolean
      configDirName?: string
      cliOnPath?: boolean
      bareWslShell?: boolean
      includeStatusExtension?: boolean
    }
  ): Promise<Record<string, string>> {
    const includeStatusExtension = options?.includeStatusExtension !== false
    const freshConfigEnv = kind === 'omp' ? this.buildFreshOmpEnv() : {}
    // WSL can load the userData fallback without installing status in a deselected host home.
    if (kind === 'omp' && options?.bareWslShell && !includeStatusExtension) {
      Object.assign(freshConfigEnv, await this.buildOmpFallbackStatusEnv())
    }
    const sourceAgentDir = existingAgentDir || getDefaultPiAgentDir(kind, options?.configDirName)
    if (kind !== 'prime-agent') {
      try {
        await this.safeRemoveOverlay(this.getPtyOverlayDir(ptyId, kind), kind)
        await this.safeRemoveOverlay(this.getLegacyOverlayDir(ptyId, kind), kind)
      } catch {
        // Locked legacy overlays must not prevent terminal startup.
      }
    }

    // Bare shells must not recreate deleted agent homes (#10196) or write into one whose CLI is gone (#43445).
    const materializeDefaultHome = options?.materializeDefaultHome !== false
    if (
      !materializeDefaultHome &&
      (options?.cliOnPath === false || !(await pathExists(sourceAgentDir)))
    ) {
      if (kind === 'omp' && includeStatusExtension) {
        return { ...freshConfigEnv, ...(await this.buildOmpFallbackStatusEnv()) }
      }
      return freshConfigEnv
    }

    if (kind === 'omp') {
      await migrateLegacyOmpOverlayState(
        sourceAgentDir,
        this.getSourceOverlayDir(sourceAgentDir, 'omp')
      )
    }

    const installed = await this.installManagedExtensions(sourceAgentDir, kind, {
      includeStatusExtension
    })
    const env: Record<string, string> = { ...freshConfigEnv }
    if (kind === 'omp') {
      env.MIO_OMP_SOURCE_AGENT_DIR = installed.sourceAgentDir
      if (installed.statusExtensionPath) {
        env.MIO_OMP_STATUS_EXTENSION = installed.statusExtensionPath
      }
    } else if (kind === 'prime-agent') {
      env.MIO_PRIME_AGENT_SOURCE_AGENT_DIR = installed.sourceAgentDir
    } else {
      env.MIO_PI_SOURCE_AGENT_DIR = installed.sourceAgentDir
    }
    return env
  }

  clearPty(ptyId: string): void {
    // Teardown lacks agent kind; sweep both PTY roots but preserve source overlays containing user state.
    for (const kind of Object.keys(OVERLAY_ROOT_DIR_NAME) as LegacyOverlayAgentKind[]) {
      void Promise.all([
        this.safeRemoveOverlay(this.getPtyOverlayDir(ptyId, kind), kind),
        this.safeRemoveOverlay(this.getLegacyOverlayDir(ptyId, kind), kind)
      ]).catch(() => {
        // Windows AV/indexer locks leave harmless stale overlays; retry on the next spawn/teardown.
      })
    }
  }
}

export const piTitlebarExtensionService = new PiTitlebarExtensionService()
