import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'
import { useAppStore } from '@/store/index'
import { readIpcErrorMessage } from '@/runtime/errors/ipc-error'
import { selectExecutionHostDisplayLabel } from '@/runtime/hosts/display/execution-host-display-label'
import { runtimeEnvironmentSupportsCapability } from '@/runtime/rpc/compatibility/runtime-capability-proof'
import {
  toRuntimeExecutionHostId,
  toSshExecutionHostId
} from '../../../../shared/execution-host/execution-host'
import type { PortForwardEntry } from '../../../../shared/remote-runtime/ssh/ssh-types'
import { NETWORK_PORT_FORWARD_RUNTIME_CAPABILITY } from '../../../../shared/remote-runtime/protocol/workspace-ports-runtime-capabilities'
import { isLoopbackBrowserUrl } from '../../../../shared/browser/navigation/loopback-browser-url'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { forwardedTargetForRemoteUrl } from './workspace-port-urls'
import { openForwardedUrlInSystemBrowser } from './forwarded-url-system-browser-open'
import { openSystemHttpLink } from '@/lib/browser/navigation/http-link-routing'
import {
  serverForwardsPorts,
  serverSshForwardTargetId,
  sshForwardsPorts,
  workspaceRunsOnServer
} from './server-port-forward-support'

export type EnsuredLoopbackForward = {
  url: string
  forward: PortForwardEntry
  created: boolean
  forwardKind: 'ssh' | 'paired'
  host: string
}

/** How a port's URL opens in the system browser; null when only Mio's browser on its host reaches it.
 *  `worktreeId` names the workspace a workspace port belongs to; the server's own listeners have none. */
export function portSystemBrowserOpener(
  url: string,
  target: RuntimeClientTarget,
  worktreeId: string | null
): (() => Promise<void>) | null {
  if (target.kind === 'local') {
    return () => openSystemHttpLink(url)
  }
  // A paired server's localhost reaches the system browser only through a forward of its port.
  return serverForwardsPorts(target.environmentId) &&
    isLoopbackBrowserUrl(url) &&
    (worktreeId === null || workspaceRunsOnServer(target.environmentId, worktreeId))
    ? () => openServerLoopbackInSystemBrowser(url, target.environmentId, worktreeId)
    : null
}

function remoteUrlPort(rawUrl: string): number | null {
  try {
    const url = new URL(rawUrl)
    return Number(url.port) || (url.protocol === 'https:' ? 443 : 80)
  } catch {
    return null
  }
}

async function resolveOrCreateForward(
  rawUrl: string,
  port: number,
  host: string,
  forwardKind: 'ssh' | 'paired',
  ensure: () => Promise<{ entry: PortForwardEntry; created: boolean }>
): Promise<EnsuredLoopbackForward | null> {
  let target: { url: string; forward: PortForwardEntry } | null
  let created: boolean
  try {
    const result = await ensure()
    target = forwardedTargetForRemoteUrl(rawUrl, [result.entry])
    created = result.created
  } catch (error) {
    console.error(`Failed to forward port ${port} from ${host}:`, error)
    showPortForwardFailure(port, host, readIpcErrorMessage(error))
    return null
  }
  if (!target) {
    showPortForwardFailure(port, host)
    return null
  }
  return {
    url: target.url,
    forward: target.forward,
    created,
    forwardKind,
    host
  }
}

async function ensureSshTargetLoopbackForward(
  rawUrl: string,
  port: number,
  targetId: string,
  host: string
): Promise<EnsuredLoopbackForward | null> {
  const ensure = window.api.ssh?.ensurePortForward
  if (ensure && sshForwardsPorts(targetId)) {
    // Main reuses a forward only while it still rides the live connection.
    return resolveOrCreateForward(rawUrl, port, host, 'ssh', () =>
      ensure({ targetId, remotePort: port })
    )
  }
  const known = forwardedTargetForRemoteUrl(
    rawUrl,
    useAppStore.getState().portForwardsByConnection[targetId] ?? []
  )
  if (known) {
    return {
      url: known.url,
      forward: known.forward,
      created: false,
      forwardKind: 'ssh',
      host
    }
  }
  toast.error(
    translate(
      'auto.lib.workspace.ports.serverPortForward.useSshPorts',
      "Couldn't forward port {{port}} from {{host}}. Forward it in Ports, then try again.",
      { port, host }
    )
  )
  return null
}

function showPortForwardFailure(port: number, host: string, detail?: string): void {
  toast.error(
    translate(
      'auto.lib.workspace.ports.serverPortForward.failed',
      "Couldn't forward port {{port}} from {{host}}. Check the connection and try again.",
      { port, host }
    ),
    detail ? { description: detail } : undefined
  )
}

/**
 * Ensures a port forward exists for a paired server's localhost URL (via SSH or runtime forward),
 * without opening a browser. Call only from a person's gesture.
 */
export async function ensureServerLoopbackForward(
  rawUrl: string,
  environmentId: string,
  /** The workspace the link or page belongs to; null for the server's own listeners. */
  worktreeId: string | null | undefined = null
): Promise<EnsuredLoopbackForward | null> {
  const port = remoteUrlPort(rawUrl)
  if (port === null) {
    return null
  }
  const state = useAppStore.getState()
  const host = selectExecutionHostDisplayLabel(state, toRuntimeExecutionHostId(environmentId))
  // A workspace on an SSH host or WSL distro the server reaches has another localhost than the server's.
  if (
    worktreeId !== null &&
    worktreeId !== undefined &&
    !workspaceRunsOnServer(environmentId, worktreeId)
  ) {
    toast.error(
      translate(
        'auto.lib.workspace.ports.serverPortForward.otherMachine',
        "Couldn't forward port {{port}}: this workspace doesn't run on {{host}} itself.",
        { port, host }
      )
    )
    return null
  }
  const sshTargetId = serverSshForwardTargetId(environmentId)
  if (sshTargetId) {
    return ensureSshTargetLoopbackForward(rawUrl, port, sshTargetId, host)
  }
  const api = window.api.runtimeEnvironments.portForwards
  let supported = false
  if (api) {
    try {
      supported = await runtimeEnvironmentSupportsCapability(
        environmentId,
        NETWORK_PORT_FORWARD_RUNTIME_CAPABILITY
      )
    } catch (error) {
      // An unreachable server is not an old one: "Update Mio" would mislead.
      console.error(`Failed to check port forwarding capability for ${host}:`, error)
      showPortForwardFailure(port, host, readIpcErrorMessage(error))
      return null
    }
  }
  if (!api || !supported) {
    toast.error(
      translate(
        'auto.lib.workspace.ports.serverPortForward.updateServer',
        "Couldn't forward port {{port}} from {{host}}. Update Mio on {{host}} and try again.",
        { port, host }
      )
    )
    return null
  }
  return resolveOrCreateForward(rawUrl, port, host, 'paired', () =>
    api.ensure({ environmentId, remotePort: port })
  )
}

async function openEnsuredForwardInSystemBrowser(
  ensured: EnsuredLoopbackForward | null,
  port: number
): Promise<void> {
  if (!ensured) {
    return
  }
  const opened = await openForwardedUrlInSystemBrowser(
    ensured.url,
    ensured.forward,
    ensured.forwardKind
  )
  if (opened && ensured.created) {
    toast.success(
      translate(
        'auto.lib.workspace.ports.serverPortForward.forwarded',
        'Forwarded port {{port}} from {{host}}',
        { port, host: ensured.host }
      ),
      {
        description: translate(
          'auto.lib.workspace.ports.serverPortForward.opened',
          'Opened {{address}} in your default browser.',
          { address: new URL(opened).host }
        )
      }
    )
  }
}

/**
 * Opens a paired server's localhost URL in the system browser through a forward of its port,
 * starting one first when needed. Never opens this computer's own localhost. Call only from a
 * person's gesture: it is the only way a forward starts without the Forward dialog.
 */
export async function openServerLoopbackInSystemBrowser(
  rawUrl: string,
  environmentId: string,
  /** The workspace the link or page belongs to; null for the server's own listeners. */
  worktreeId: string | null | undefined
): Promise<void> {
  const port = remoteUrlPort(rawUrl)
  if (port === null) {
    return
  }
  const ensured = await ensureServerLoopbackForward(rawUrl, environmentId, worktreeId)
  await openEnsuredForwardInSystemBrowser(ensured, port)
}

/** Opens an SSH host's localhost URL in the system browser through a forward of its port, starting
 *  one first when needed. Never opens this computer's own localhost. Call only from a person's gesture. */
export async function openSshLoopbackInSystemBrowser(
  rawUrl: string,
  targetId: string
): Promise<void> {
  const port = remoteUrlPort(rawUrl)
  if (port === null) {
    return
  }
  const host = selectExecutionHostDisplayLabel(
    useAppStore.getState(),
    toSshExecutionHostId(targetId)
  )
  const ensured = await ensureSshTargetLoopbackForward(rawUrl, port, targetId, host)
  await openEnsuredForwardInSystemBrowser(ensured, port)
}
