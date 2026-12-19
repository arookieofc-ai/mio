/* oxlint-disable max-lines -- Paired-page commands share one dispatch surface. */
import { BrowserError } from '../../browser/browser-error'
import type { RuntimeBrowserCommands } from '../../runtime/browser/commands/browser-commands'
import type { RuntimeBrowserCommandHost } from '../../runtime/browser/commands/browser-command-contracts'
import type {
  BrowserTabListResult,
  BrowserTabShowResult,
  BrowserTabSwitchResult
} from '../../../shared/browser/runtime/runtime-browser-contracts'
import { isRecord } from '../../../shared/validation/is-record'
import { browserUnavailableError } from '../../runtime/browser/installation/runtime-browser-commands-factory'
import { browserTabCreateClientPageStartsActive } from '../../runtime/browser/tabs/browser-tab-create-publication'
import {
  closeBrowserPageWithoutEngine,
  resolveClientPageToClose,
  retireRuntimeBrowserClientPage
} from '../../runtime/browser/client-pages/browser-client-page-close'
import {
  createBrowserClientPage,
  createBrowserPageOnPairedHost,
  DEFAULT_BROWSER_PROFILE_ID,
  hasPairedPageHost,
  openBrowserUrlOnClient
} from '../../runtime/browser/client-pages/browser-client-page-opening'
import { opensOnPairedDesktop } from '../../runtime/browser/client-pages/server-agent-tab-placement'
import { cloneBrowserClientPage } from '../../runtime/browser/client-pages/browser-client-page-clone'
import {
  BrowserClientPageQueries,
  yieldClientPageSelection,
  type BrowserEngineTabs
} from '../../runtime/browser/client-pages/browser-client-page-queries'

import {
  findListedBrowserTab,
  readBrowserTabAnnotations
} from '../../runtime/browser/tabs/browser-tab-annotations'
import {
  miodBrowserProfileId,
  resolveDesktopBrowserProfile,
  type BrowserProfileResolvers
} from './miod-browser-profile-resolution'

type Forward = (args: unknown[], name?: string) => unknown

const LOGICAL_TAB_QUERIES = [
  'browserTabList',
  'browserTabCurrent',
  'browserTabShow',
  'browserTabSwitch'
] as const

export function miodClientPageCommand<
  K extends
    | 'browserTabCreate'
    | 'browserOpenUrlOnClient'
    | 'browserTabProfileShow'
    | 'browserTabProfileClone'
>(
  host: RuntimeBrowserCommandHost,
  name: K,
  forward: Forward,
  engineAvailable: () => boolean,
  profiles?: BrowserProfileResolvers
): RuntimeBrowserCommands[K] | undefined
export function miodClientPageCommand(
  host: RuntimeBrowserCommandHost,
  name: string,
  forward: Forward,
  engineAvailable: () => boolean,
  profiles?: BrowserProfileResolvers
): ((...args: never[]) => unknown) | undefined
export function miodClientPageCommand(
  host: RuntimeBrowserCommandHost,
  name: string,
  forward: Forward,
  engineAvailable: () => boolean,
  profiles: BrowserProfileResolvers = {}
): ((...args: never[]) => unknown) | undefined {
  const logicalTabs = (): BrowserClientPageQueries =>
    new BrowserClientPageQueries(
      host,
      miodProfileLabel,
      engineAvailable() ? engineTabs(forward) : null
    )
  if (name === 'browserOpenUrlOnClient') {
    return async (...args: Parameters<RuntimeBrowserCommands['browserOpenUrlOnClient']>) =>
      openBrowserUrlOnClient(
        host,
        args[0],
        args[1]?.signal,
        await resolveDesktopBrowserProfile(
          host,
          profiles,
          undefined,
          await host.resolveBrowserWorkspace(args[0].worktree)
        )
      )
  }
  if (name === 'browserTabCreate') {
    return (...args: Parameters<RuntimeBrowserCommands['browserTabCreate']>) =>
      createTab(host, args, forward, engineAvailable, profiles)
  }
  if (name === 'browserTabClose') {
    return async (...args: Parameters<RuntimeBrowserCommands['browserTabClose']>) => {
      const params = args[0] ?? {}
      // Logical indices/current selection may refer to desktop-hosted pages.
      const page = await resolveClientPageToClose(host, logicalTabs(), params)
      if (page) {
        return retireRuntimeBrowserClientPage(host, page)
      }
      return engineAvailable()
        ? forward(args)
        : closeBrowserPageWithoutEngine(host, params, browserUnavailableError)
    }
  }
  if (name === 'browserTabAnnotations') {
    return async (...args: Parameters<RuntimeBrowserCommands['browserTabAnnotations']>) => {
      const { page, worktree } = args[0] ?? {}
      // The engine's active flags are global, so a worktree's current tab needs its own query.
      const tab = page
        ? findListedBrowserTab((await logicalTabs().browserTabList({ worktree })).tabs, page)
        : (await logicalTabs().browserTabCurrent({ worktree })).tab
      return readBrowserTabAnnotations(host, tab)
    }
  }
  if (name === 'browserTabProfileShow') {
    return async (...args: Parameters<RuntimeBrowserCommands['browserTabProfileShow']>) => {
      if (!host.getRuntimeBrowserPageRegistry().getPage(args[0].page)) {
        return forward(args)
      }
      const { tab } = await logicalTabs().browserTabShow(args[0])
      return {
        browserPageId: tab.browserPageId,
        worktreeId: tab.worktreeId ?? null,
        profileId: tab.profileId ?? null,
        profileLabel: tab.profileLabel ?? null
      }
    }
  }
  if (name === 'browserTabProfileClone') {
    return async (...args: Parameters<RuntimeBrowserCommands['browserTabProfileClone']>) => {
      const params = args[0]
      const pages = host.getRuntimeBrowserPageRegistry()
      const workspace = params.worktree
        ? await host.resolveBrowserWorkspace(params.worktree)
        : undefined
      const workspaceId = workspace?.id
      const source = params.page
        ? pages.getPage(params.page)
        : workspaceId !== undefined
          ? pages.listPages(workspaceId).find((page) => page.active)
          : undefined
      if (!source) {
        return forward(args)
      }
      if (workspaceId !== undefined && source.workspaceId !== workspaceId) {
        throw new BrowserError(
          'browser_tab_not_found',
          `Browser page ${source.browserPageId} was not found in this worktree`
        )
      }
      const profile = miodProfileLabel(
        await resolveDesktopBrowserProfile(host, profiles, params.profileId, workspace)
      )
      const created = await cloneBrowserClientPage(host, source, profile.id)
      return {
        browserPageId: created.browserPageId,
        sourceBrowserPageId: source.browserPageId,
        profileId: profile.id,
        profileLabel: profile.label
      }
    }
  }
  const query = LOGICAL_TAB_QUERIES.find((candidate) => candidate === name)
  if (query) {
    return (...args: unknown[]) => {
      const hasClientPages = host.getRuntimeBrowserPageRegistry().listPages().length > 0
      if (!hasClientPages && (engineAvailable() || !hasPairedPageHost(host))) {
        return forward(args)
      }
      return callTabQuery(logicalTabs(), query, args)
    }
  }
  return undefined
}

async function createTab(
  host: RuntimeBrowserCommandHost,
  [params, caller]: Parameters<RuntimeBrowserCommands['browserTabCreate']>,
  forward: Forward,
  engineAvailable: () => boolean,
  profiles: BrowserProfileResolvers
): Promise<unknown> {
  if (params?.placement?.kind === 'client') {
    const placement = params.placement
    const worktree = params.worktree
      ? await host.resolveBrowserWorkspace(params.worktree)
      : undefined
    const browserProfileId = await resolveDesktopBrowserProfile(
      host,
      profiles,
      params.profileId,
      worktree
    )
    return createBrowserClientPage(
      host,
      { ...params, placement },
      { worktree, browserProfileId, caller }
    )
  }
  const hasEngine = engineAvailable()
  const workspace = params?.worktree
    ? await host.resolveBrowserWorkspace(params.worktree)
    : undefined
  const profileId = hasEngine
    ? (params?.profileId ?? (await profiles.engineDefault?.()))
    : profiles.desktopProfile
      ? await resolveDesktopBrowserProfile(host, profiles, params?.profileId, workspace)
      : params?.profileId
  const pinned = profileId ?? DEFAULT_BROWSER_PROFILE_ID
  const createOnEngine = async (): Promise<unknown> => {
    const created = await forward([{ ...params, profileId: pinned }, caller])
    if (
      hasEngine &&
      browserTabCreateClientPageStartsActive(params?.activate) &&
      host.getRuntimeBrowserPageRegistry().listPages().length > 0
    ) {
      await yieldClientPageSelection(host, params?.worktree)
    }
    return created
  }
  // Engine tabs reach no client, so this host's own agents open on a paired desktop when one can host.
  // The engine keeps profiles miod cannot describe to a desktop.
  const engineOnlyProfile = hasEngine && pinned !== DEFAULT_BROWSER_PROFILE_ID
  const canUseEngine = hasEngine
  if (!engineOnlyProfile && opensOnPairedDesktop(host, params, caller, canUseEngine)) {
    return createBrowserPageOnPairedHost(
      host,
      params ?? {},
      profiles.desktopProfile ? pinned : miodBrowserProfileId(pinned),
      canUseEngine ? async () => requireCreatedPage(await createOnEngine()) : undefined,
      caller?.signal
    )
  }
  return createOnEngine()
}

function requireCreatedPage(value: unknown): { browserPageId: string } {
  return requireTabResult(value, isTabSwitchResult)
}

function engineTabs(forward: Forward): BrowserEngineTabs {
  return {
    list: async (params) =>
      requireTabResult(await forward([params], 'browserTabList'), isTabListResult),
    current: async (params) =>
      requireTabResult(await forward([params], 'browserTabCurrent'), isTabShowResult),
    switchTo: async (params) =>
      requireTabResult(await forward([params], 'browserTabSwitch'), isTabSwitchResult)
  }
}

function requireTabResult<T>(value: unknown, guard: (candidate: unknown) => candidate is T): T {
  if (!guard(value)) {
    throw new BrowserError('browser_error', 'The browser engine returned an unreadable tab result.')
  }
  return value
}

function isTabListResult(value: unknown): value is BrowserTabListResult {
  return (
    isRecord(value) &&
    Array.isArray(value.tabs) &&
    value.tabs.every(
      (tab: unknown) =>
        isRecord(tab) && typeof tab.browserPageId === 'string' && typeof tab.active === 'boolean'
    )
  )
}

function isTabShowResult(value: unknown): value is BrowserTabShowResult {
  return isRecord(value) && isRecord(value.tab) && typeof value.tab.browserPageId === 'string'
}

function isTabSwitchResult(value: unknown): value is BrowserTabSwitchResult {
  return isRecord(value) && typeof value.browserPageId === 'string'
}

function callTabQuery(
  queries: BrowserClientPageQueries,
  name: (typeof LOGICAL_TAB_QUERIES)[number],
  args: unknown[]
): unknown {
  const params: Record<string, unknown> = isRecord(args[0]) ? args[0] : {}
  const worktree = typeof params.worktree === 'string' ? params.worktree : undefined
  const page = typeof params.page === 'string' ? params.page : undefined
  switch (name) {
    case 'browserTabList':
      return queries.browserTabList({ worktree })
    case 'browserTabCurrent':
      return queries.browserTabCurrent({ worktree })
    case 'browserTabShow':
      if (!page) {
        throw new BrowserError('invalid_argument', 'Missing required --page')
      }
      return queries.browserTabShow({ page, worktree })
    case 'browserTabSwitch':
      return queries.browserTabSwitch({
        worktree,
        page,
        index: typeof params.index === 'number' ? params.index : undefined,
        focus: typeof params.focus === 'boolean' ? params.focus : undefined
      })
  }
}

function miodProfileLabel(browserProfileId: string): { id: string; label: string } {
  return {
    id: browserProfileId,
    label: browserProfileId === DEFAULT_BROWSER_PROFILE_ID ? 'Default' : browserProfileId
  }
}
