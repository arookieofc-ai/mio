import { workspaceMethod } from '../method-by-permission'
import { requireSwitchedOn } from '../../../construction/require-sidebar-inputs-enabled'
import { readRuntimeDesktopSidebarFacts } from '../../../sidebar-inputs/sidebar-inputs-feed-domains'
import { isHostOwnPhone } from '../../callers/host-own-phone'
import { SidebarInputsReadParams } from '../../../../../shared/sidebar-list/feed/sidebar-inputs-feed-contract'
import { SidebarSessionBeginParams } from '../../../../../shared/rpc-contract/client-ui/sidebar-session-params'
import { SetCollapsedParams } from '../../../../../shared/rpc-contract/workspaces/workspace-view-collapse-params'
import { setCollapsedSection } from '../../../client/settings/workspace-view-collapse-writes'
import { ClientWorkspaceViewParams } from '../../../../../shared/rpc-contract/client-ui/client-workspace-view-params'

// Registered only with MIO_SIDEBAR_INPUTS=main, so the producers below always exist.

export const SIDEBAR_INPUT_METHODS = [
  workspaceMethod('sidebarInputs.activityFacts', null, async (_params, { runtime }) =>
    requireSwitchedOn(runtime.sidebarFacts).getWorkspaceActivityFacts()
  ),
  workspaceMethod('sidebarInputs.desktopFacts', null, async (_params, { runtime }) =>
    readRuntimeDesktopSidebarFacts(runtime.requireStore(), await runtime.readStoreInstallationId())
  ),
  workspaceMethod('sidebarInputs.pairedServerRows', null, async (_params, { runtime }) =>
    requireSwitchedOn(runtime.pairedServerRows).snapshot()
  ),
  workspaceMethod('sidebarInputs.workspaceRows', null, async (_params, { runtime }) => {
    const rows = requireSwitchedOn(runtime.workspaceRows)
    // A one-shot read covers every scan asked for before it, as the fresh listing it replaced did.
    await rows.settled()
    return rows.snapshot() ?? { revision: rows.revision.value, rows: {} }
  }),
  workspaceMethod('sidebarInputs.reviewFacts', null, async (_params, { runtime }) =>
    requireSwitchedOn(runtime.sidebarFacts).getWorkspaceReviewFacts()
  ),
  workspaceMethod('sidebarInputs.temporal', null, async (_params, { runtime }) =>
    requireSwitchedOn(runtime.sidebarFacts).getSidebarTemporalSnapshot()
  ),
  // Serve only this host's window/own phone; delegated phones use their desktop feed, while other desktops/web build their own.
  workspaceMethod('sidebarInputs.read', SidebarInputsReadParams, async (params, context) => {
    const feed = requireSwitchedOn(context.runtime.sidebarInputsFeed)
    const { connectionId } = context
    const ownView = isHostOwnPhone(context) || context.caller?.kind === 'desktop'
    if (!ownView || connectionId === undefined) {
      throw Object.assign(
        new Error('Only this host’s own window and phone read its sidebar feed.'),
        {
          code: 'forbidden'
        }
      )
    }
    // A connection already closed has run its cleanups; subscribing it now would never release.
    if (context.signal?.aborted) {
      throw new Error('client_disconnected')
    }
    // Subscribed from a connection's first read until it closes.
    if (feed.acquire(connectionId)) {
      context.runtime.registerSubscriptionCleanup(
        `sidebar-inputs-feed-${connectionId}`,
        () => feed.release(connectionId),
        connectionId
      )
    }
    return feed.read(params)
  }),
  workspaceMethod(
    'sidebarSession.begin',
    SidebarSessionBeginParams,
    async ({ sessionId }, { runtime }) => {
      requireSwitchedOn(runtime.sidebarFacts).beginSidebarListSession(sessionId)
      return { ok: true }
    }
  ),
  workspaceMethod('sidebarInputs.workspaceCreations', null, async (_params, { runtime }) =>
    requireSwitchedOn(runtime.workspaceLifecycle).creationsSnapshot()
  ),
  // What a client window shows, so this host raises no unread flag on it; held until it closes.
  workspaceMethod(
    'sidebarInputs.reportView',
    ClientWorkspaceViewParams,
    async (params, { runtime, connectionId, signal }) => {
      const viewers = requireSwitchedOn(runtime.sidebarFacts).workspaceViewers
      // A view outlives the call, so it needs a connection whose close drops it.
      if (connectionId === undefined || signal?.aborted) {
        throw new Error('client_disconnected')
      }
      if (viewers.reportClientView(connectionId, params)) {
        runtime.registerSubscriptionCleanup(
          `sidebar-view-${connectionId}`,
          () => viewers.dropClient(connectionId),
          connectionId
        )
      }
      return { ok: true }
    }
  ),
  // Match ui.set callers because collapsedGroups is a shared-view preference.
  workspaceMethod('ui.setCollapsed', SetCollapsedParams, (params, { runtime }) =>
    setCollapsedSection(runtime, requireSwitchedOn(runtime.collapseWriteOrder), params)
  )
]
