import { randomUUID } from 'node:crypto'
import { getRuntimeDesktopSurface } from '../../construction/runtime-desktop-surface'
import type {
  RuntimeDesktopIpcEvent,
  RuntimeDesktopWebContents
} from '../../construction/runtime-desktop-surface'
import type { MobileTerminalCommand } from './mobile-terminal-startup'
import type { MobileTerminalCreateOptions } from './mobile-terminal-create'

export function requestMobileTerminalRendererTabCreate(args: {
  rendererWebContents: RuntimeDesktopWebContents
  worktreeId: string
  afterDesktopTabId: string | undefined
  startupCommand: MobileTerminalCommand
  opts: MobileTerminalCreateOptions
  cwd: string | undefined
}): Promise<{ tabId: string; title: string }> {
  const { rendererWebContents, worktreeId, afterDesktopTabId, startupCommand, opts, cwd } = args
  const requestId = randomUUID()
  return new Promise<{ tabId: string; title: string }>((resolve, reject) => {
    const timer = setTimeout(() => {
      getRuntimeDesktopSurface().removeIpcListener('terminal:tabCreateReply', handler)
      opts.signal?.removeEventListener('abort', onAbort)
      reject(new Error('Terminal creation timed out'))
    }, 10_000)
    // Disconnect cancels only this wait; preserve the renderer tab/shell for host use and reconnect mirrors (#7718).
    const onAbort = (): void => {
      clearTimeout(timer)
      getRuntimeDesktopSurface().removeIpcListener('terminal:tabCreateReply', handler)
      reject(new Error('client_disconnected'))
    }
    const handler = (
      event: RuntimeDesktopIpcEvent,
      r: { requestId: string; tabId?: string; title?: string; error?: string }
    ): void => {
      if (event.sender !== rendererWebContents || r.requestId !== requestId) {
        return
      }
      clearTimeout(timer)
      getRuntimeDesktopSurface().removeIpcListener('terminal:tabCreateReply', handler)
      opts.signal?.removeEventListener('abort', onAbort)
      if (r.error) {
        reject(new Error(r.error))
      } else {
        resolve({ tabId: r.tabId!, title: r.title ?? '' })
      }
    }
    opts.signal?.addEventListener('abort', onAbort, { once: true })
    getRuntimeDesktopSurface().onIpc('terminal:tabCreateReply', handler)
    rendererWebContents.send('terminal:requestTabCreate', {
      requestId,
      worktreeId,
      afterTabId: afterDesktopTabId,
      targetGroupId: opts.targetGroupId,
      command: startupCommand.command,
      ...(opts.shellOverride ? { shellOverride: opts.shellOverride } : {}),
      cwd,
      ...(startupCommand.env ? { env: startupCommand.env } : {}),
      ...(startupCommand.envToDelete ? { envToDelete: startupCommand.envToDelete } : {}),
      ...(startupCommand.launchConfig ? { launchConfig: startupCommand.launchConfig } : {}),
      ...(startupCommand.launchAgent ? { launchAgent: startupCommand.launchAgent } : {}),
      ...(startupCommand.sessionOptions ? { sessionOptions: startupCommand.sessionOptions } : {}),
      ...(opts.trustWorktreeId ? { trustWorktreeId: opts.trustWorktreeId } : {}),
      ...(opts.viewMode ? { viewMode: opts.viewMode } : {}),
      startupCommandDelivery: startupCommand.startupCommandDelivery,
      source: 'runtime-session',
      activate: opts.activate
    })
  })
}
