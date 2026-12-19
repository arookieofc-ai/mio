import { getRuntimeBrowserDesktopAdapter } from '../installation/runtime-browser-desktop-adapter'
import { randomUUID } from 'node:crypto'
import {
  getRuntimeDesktopSurface,
  type RuntimeDesktopIpcEvent
} from '../../construction/runtime-desktop-surface'
import type { RuntimeBrowserCommandHost } from '../commands/browser-command-contracts'
import type { BrowserTabSplitDirection } from '../../../../shared/browser/workspaces/browser-tab-split-direction'
import type { BrowserTabCreateRequest } from '../../../../shared/browser/workspaces/browser-tab-create-request'

export async function createBrowserTabInRenderer(
  host: Pick<RuntimeBrowserCommandHost, 'getAuthoritativeWindow'>,
  url: string,
  worktreeId: string | undefined,
  profileId: string | null | undefined,
  sessionPartition: string | undefined,
  activate?: boolean,
  requestedPageId?: string,
  /** Used only when `worktreeId` is unset and no workspace is active in the renderer. */
  fallbackWorktreeId?: string,
  split?: { direction: BrowserTabSplitDirection; fromTabId?: string }
): Promise<{ browserPageId: string }> {
  const rendererWebContents = host.getAuthoritativeWindow().webContents
  const requestId = randomUUID()
  const hostDefault =
    profileId === undefined
      ? getRuntimeBrowserDesktopAdapter().getDefaultNewTabProfile()
      : undefined

  const browserPageId = await new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => {
      getRuntimeDesktopSurface().removeIpcListener('browser:tabCreateReply', handler)
      reject(new Error('Tab creation timed out'))
    }, 10_000)

    const handler = (
      event: RuntimeDesktopIpcEvent,
      reply: { requestId: string; browserPageId?: string; error?: string }
    ): void => {
      if (event.sender !== rendererWebContents || reply.requestId !== requestId) {
        return
      }
      clearTimeout(timer)
      getRuntimeDesktopSurface().removeIpcListener('browser:tabCreateReply', handler)
      if (reply.error) {
        reject(new Error(reply.error))
      } else {
        resolve(reply.browserPageId!)
      }
    }
    getRuntimeDesktopSurface().onIpc('browser:tabCreateReply', handler)
    const request: BrowserTabCreateRequest = {
      requestId,
      url,
      worktreeId,
      ...(requestedPageId ? { browserPageId: requestedPageId } : {}),
      // undefined preserves renderer default-profile inheritance; null would override it.
      sessionProfileId: profileId,
      sessionPartition,
      ...(hostDefault
        ? {
            hostDefaultProfileId: hostDefault.scope === 'default' ? null : hostDefault.id,
            hostDefaultPartition:
              hostDefault.scope === 'default' ? undefined : hostDefault.partition
          }
        : {}),
      activate,
      ...(fallbackWorktreeId ? { fallbackWorktreeId } : {}),
      ...(split ? { split: split.direction, splitFromTabId: split.fromTabId } : {})
    }
    rendererWebContents.send('browser:requestTabCreate', request)
  })

  return { browserPageId }
}
