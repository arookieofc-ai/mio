import { removeTree } from '../../../../shared/file-write/windows-transient-lock-removal'
import {
  stopAnsweringElectronSidecar,
  stopElectronSidecar,
  type ElectronSidecarProfile
} from './electron-sidecar-profile'
import { retireSidecarPages } from './electron-sidecar-session-tabs'
import type { RuntimeMetadata } from '../../../../shared/remote-runtime/bootstrap/runtime-bootstrap'
import type { RuntimeBrowserCommandHost } from '../../../runtime/browser/commands/browser-command-contracts'
import type { ElectronSidecarPage } from './electron-sidecar-tab-registry'

export async function stopElectronServeBrowserProcess(options: {
  getPid: () => number | null
  metadata: RuntimeMetadata | null
  profile: ElectronSidecarProfile | null
  pages: readonly ElectronSidecarPage[]
  hosts: Set<RuntimeBrowserCommandHost>
  clear: () => void
}): Promise<void> {
  const childPid = options.getPid()
  const { metadata, profile } = options
  options.clear()
  retireSidecarPages(options.hosts, options.pages)
  if (childPid !== null) {
    await stopElectronSidecar(metadata?.pid ?? childPid)
  } else if (metadata) {
    await stopAnsweringElectronSidecar(metadata)
  }
  if (profile && !profile.persistent) {
    await removeTree(profile.path).catch((error: unknown) =>
      console.warn('[miod] Electron browser sidecar data was not removed:', error)
    )
  }
}
