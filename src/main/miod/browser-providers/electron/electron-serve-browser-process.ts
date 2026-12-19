import {
  BROWSER_EXPECT_URL_RUNTIME_CAPABILITY,
  BROWSER_GOOGLE_COOKIE_CLEAR_CAPABILITY
} from '../../../../shared/browser/runtime/browser-runtime-capabilities'
import {
  BROWSER_EXPECT_URL_UNSUPPORTED_CODE,
  BrowserExpectedUrlMismatch
} from '../../../../shared/browser/client-hosting/browser-expected-url'
import { browserExpectedUrlMismatchError } from '../../../browser/cdp/input/browser-expected-page-url'
import { BrowserError } from '../../../browser/browser-error'
import type { RuntimeBrowserCommandHost } from '../../../runtime/browser/commands/browser-command-contracts'
import type { RuntimeBrowserCommands } from '../../../runtime/browser/commands/browser-commands'
import type { RuntimeMetadata } from '../../../../shared/remote-runtime/bootstrap/runtime-bootstrap'
import type { RuntimeMobileSessionBrowserTab } from '../../../../shared/remote-runtime/session-graph/runtime-mobile-session-tab-contracts'
import { BROWSER_UNAVAILABLE_ERROR_CODE } from '../../../../shared/remote-runtime/session-graph/runtime-session-contracts'
import type { spawnProcess } from '@mio/process-host'
import { isProcessAlive } from '../../../../shared/remote-runtime/serve-supervisor/serve-bundle-coordination'
import { removeTree } from '../../../../shared/file-write/windows-transient-lock-removal'
import { sendMiodSidecarRequest } from '../miod-sidecar-runtime-client'
import { browserWaitRequestTimeoutMs } from '../../../../shared/browser/automation/browser-wait-timeout'
import {
  launchOnElectronSidecarProfile,
  stopAnsweringElectronSidecar,
  stopElectronSidecar,
  type ElectronSidecarProfile
} from './electron-sidecar-profile'
import { launchElectronServeBrowser } from './electron-serve-browser-launch'
import {
  ElectronSidecarTabRegistry,
  type ElectronSidecarPage
} from './electron-sidecar-tab-registry'
import {
  projectSidecarSessionTabs,
  publishSidecarSwitchedTab,
  retireSidecarPages,
  syncSidecarTabMetadata
} from './electron-sidecar-session-tabs'
import {
  closeSavedTabWithoutSidecarPage,
  ElectronSidecarTabOpens,
  prepareSidecarCreateParams
} from './electron-sidecar-tab-create'
import * as SidecarResults from './electron-sidecar-result-schemas'
import {
  electronSidecarRuntimeMethodName,
  TARGETLESS_BROWSER_METHODS
} from './electron-sidecar-method-routing'
import { ElectronSidecarDefaultProfileCache } from './electron-sidecar-default-profile'

export class ElectronServeBrowserProcess {
  private child: ReturnType<typeof spawnProcess> | null = null
  private metadata: RuntimeMetadata | null = null
  private readonly tabs = new ElectronSidecarTabRegistry()
  private readonly tabOpens = new ElectronSidecarTabOpens()
  private readonly hosts = new Set<RuntimeBrowserCommandHost>()
  private sidecarCapabilities: readonly string[] = []
  private sidecarProfile: ElectronSidecarProfile | null = null
  private readonly defaultProfileCache = new ElectronSidecarDefaultProfileCache()
  private readonly request = sendMiodSidecarRequest

  constructor(
    private readonly executablePath: string,
    private readonly miodUserDataPath: string
  ) {}

  async start(signal?: AbortSignal): Promise<void> {
    this.sidecarCapabilities = []
    this.defaultProfileCache.reset()
    signal?.throwIfAborted()
    await launchOnElectronSidecarProfile(
      this.miodUserDataPath,
      (profile) => this.launch(profile, signal),
      // Retry only an app that exited on its own, after this attempt is cleaned up.
      async () => (this.pid() === null && !signal?.aborted ? this.stop().then(() => true) : false)
    )
  }

  private async launch(profile: ElectronSidecarProfile, signal?: AbortSignal): Promise<void> {
    this.sidecarProfile = profile
    const launched = await launchElectronServeBrowser({
      executablePath: this.executablePath,
      profile,
      request: this.request,
      signal,
      onChild: (child) => {
        this.child = child
      }
    })
    this.metadata = launched.metadata
    this.sidecarCapabilities = launched.capabilities
  }

  createCommands(host: RuntimeBrowserCommandHost): RuntimeBrowserCommands {
    this.hosts.add(host)
    return new Proxy({} as RuntimeBrowserCommands, {
      // Startup checks membership before resolving commands dynamically.
      has: (_target, property) => typeof property === 'string' && property !== 'then',
      get: (_target, property) => {
        if (property === 'then' || typeof property !== 'string') {
          return undefined
        }
        return (...args: unknown[]) => this.invoke(host, property, args)
      }
    })
  }
  supportsGoogleCookieClear(): boolean {
    return (
      this.isAvailable() &&
      this.sidecarCapabilities.includes(BROWSER_GOOGLE_COOKIE_CLEAR_CAPABILITY)
    )
  }

  isAvailable(): boolean {
    return this.metadata !== null && isProcessAlive(this.metadata.pid)
  }

  getEngineDefaultProfileId(): Promise<string | null> {
    return this.defaultProfileCache.resolve(this.metadata, this.isAvailable(), this.request)
  }

  private retirePage(host: RuntimeBrowserCommandHost, page: ElectronSidecarPage): void {
    this.tabs.delete(page)
    if (page.worktreeId) {
      host.retireRuntimeOwnedBrowserSessionTab?.(page.worktreeId, page.publicPageId)
    }
  }

  /** Projects live sidecar pages as workspace session tabs for clients. */
  sessionTabsForWorktree(worktreeId: string): RuntimeMobileSessionBrowserTab[] {
    return projectSidecarSessionTabs(this.tabs, worktreeId)
  }

  /** Read child exit state so recycled PIDs cannot identify an unrelated process. */
  pid(): number | null {
    const child = this.child
    return child?.pid && child.exitCode === null && child.signalCode === null ? child.pid : null
  }

  async stop(): Promise<void> {
    const childPid = this.pid()
    const { metadata, sidecarProfile: profile } = this
    const retiredPages = [...this.tabs.allPages()]
    this.child = null
    this.metadata = null
    this.sidecarCapabilities = []
    this.sidecarProfile = null
    this.defaultProfileCache.reset()
    this.tabs.clear()
    retireSidecarPages(this.hosts, retiredPages)
    if (childPid !== null) {
      await stopElectronSidecar(metadata?.pid ?? childPid)
    } else if (metadata) {
      // The child is gone, so its pids may be recycled; signal only a sidecar that still answers.
      await stopAnsweringElectronSidecar(metadata)
    }
    if (profile && !profile.persistent) {
      // Windows helpers may briefly hold this temp profile; cleanup failure must not strand the instance lock.
      await removeTree(profile.path).catch((error: unknown) =>
        console.warn('[miod] Electron browser sidecar data was not removed:', error)
      )
    }
  }

  private async invoke(
    host: RuntimeBrowserCommandHost,
    method: string,
    args: unknown[]
  ): Promise<unknown> {
    if (method === 'browserScreencast') {
      throw new BrowserError(
        'browser_screencast_unavailable',
        'The miod Electron provider does not proxy screencast.'
      )
    }
    const metadata = this.metadata
    if (!metadata) {
      throw new BrowserError(
        BROWSER_UNAVAILABLE_ERROR_CODE,
        'The Electron browser provider is not running.'
      )
    }
    const original = (args[0] ?? {}) as Record<string, unknown>
    // The sidecar is the installed app, which can be older and would drop the field.
    if (
      original.expectUrl !== undefined &&
      !this.sidecarCapabilities.includes(BROWSER_EXPECT_URL_RUNTIME_CAPABILITY)
    ) {
      throw new BrowserError(
        BROWSER_EXPECT_URL_UNSUPPORTED_CODE,
        'The installed Mio app that runs this server’s browser cannot check --expect-url. Update it or drop the flag.'
      )
    }
    const worktreeId =
      typeof original.worktree === 'string'
        ? (await host.resolveBrowserWorkspace(original.worktree)).id
        : undefined
    const params: Record<string, unknown> = { ...original, worktree: undefined }
    const requestedPageId = typeof original.page === 'string' ? original.page : undefined
    const requestedIndex = typeof original.index === 'number' ? original.index : undefined
    let targetPage: ElectronSidecarPage | undefined
    let rpcMethod = electronSidecarRuntimeMethodName(method)
    const answered =
      method === 'browserTabCreate'
        ? prepareSidecarCreateParams(params, this.tabs, requestedPageId, worktreeId)
        : method === 'browserTabClose' && requestedPageId
          ? closeSavedTabWithoutSidecarPage(host, this.tabs, worktreeId, requestedPageId)
          : null
    if (answered) {
      return answered
    }

    if (method === 'browserTabCurrent' && worktreeId) {
      targetPage = this.tabs.active(worktreeId)
      rpcMethod = 'browser.tabShow'
      params.page = targetPage.sidecarPageId
    } else if (method === 'browserTabSwitch' || method === 'browserTabClose') {
      targetPage = requestedPageId
        ? this.tabs.require(requestedPageId, worktreeId)
        : requestedIndex !== undefined
          ? this.tabs.pageAt(worktreeId, requestedIndex)
          : worktreeId
            ? this.tabs.active(worktreeId)
            : undefined
      if (targetPage) {
        params.page = targetPage.sidecarPageId
        delete params.index
      }
    } else if (requestedPageId && method !== 'browserTabCreate') {
      targetPage = this.tabs.require(requestedPageId, worktreeId)
      params.page = targetPage.sidecarPageId
    } else if (worktreeId && !TARGETLESS_BROWSER_METHODS[method]) {
      targetPage = this.tabs.active(worktreeId)
      params.page = targetPage.sidecarPageId
    }

    const send = async (): Promise<unknown> => {
      try {
        return await this.defaultProfileCache.track(method, () => this.request(
          metadata,
          rpcMethod,
          params,
          method === 'browserWait' ? browserWaitRequestTimeoutMs(params.timeout) : undefined
        ))
      } catch (error) {
        if (
          targetPage &&
          error instanceof BrowserError &&
          (error.code === 'browser_tab_not_found' || error.code === 'browser_tab_closed')
        ) {
          this.retirePage(host, targetPage)
        }
        // The sidecar named its own page id, which the caller's --page can't use.
        const mismatch =
          error instanceof BrowserError
            ? BrowserExpectedUrlMismatch.safeParse(this.tabs.rewriteResult(error.data))
            : null
        throw mismatch?.success ? browserExpectedUrlMismatchError(mismatch.data) : error
      }
    }
    if (method === 'browserTabCreate') {
      const profileId = typeof original.profileId === 'string'
        ? original.profileId
        : (await this.getEngineDefaultProfileId()) ?? 'default'
      params.profileId = profileId
      return this.tabOpens.create({
        host,
        tabs: this.tabs,
        worktreeId,
        requestedPageId,
        original: { ...original, profileId },
        rawCaller: args[1],
        send,
        close: (page) => this.request(metadata, 'browser.tabClose', { page })
      })
    }
    const result = await send()
    if (method === 'browserTabList') {
      const listed = SidecarResults.BrowserTabListResult.parse(result)
      const tabs = this.tabs.reconcileTabs(listed.tabs, worktreeId, {
        onRemoved: (removed) => this.retirePage(host, removed),
        onChangedWorktree: (id) => host.notifyHeadlessBrowserSessionTabsChanged?.(id)
      })
      return { ...listed, tabs }
    }
    if (method === 'browserTabSwitch') {
      const switched = SidecarResults.BrowserPageResult.parse(result)
      const page = this.tabs.pageForSidecar(switched.browserPageId)
      if (page) {
        this.tabs.setActive(page)
        if (page.worktreeId) {
          const focus = typeof original.focus === 'boolean' ? original.focus : undefined
          await publishSidecarSwitchedTab(host, page.worktreeId, page.publicPageId, focus)
        }
      }
      return {
        ...switched,
        ...(requestedIndex !== undefined ? { switched: requestedIndex } : {}),
        browserPageId: this.tabs.publicPageId(switched.browserPageId)
      }
    }
    if (method === 'browserTabClose') {
      const closed = SidecarResults.BrowserCloseResult.parse(result)
      if (closed.closed && targetPage) {
        this.retirePage(host, targetPage)
      } else if (closed.closed) {
        // Implicit global closes do not identify a registry entry; reconcile to retire whichever page closed.
        await this.invoke(host, 'browserTabList', [{}]).catch(() => {})
      }
      return closed
    }
    if (method === 'browserTabProfileClone') {
      const cloned = SidecarResults.BrowserPageResult.parse(result)
      const page = this.tabs.register(cloned.browserPageId, undefined, targetPage?.worktreeId, {
        ...(targetPage ? { url: targetPage.url, title: targetPage.title } : {}),
        profileId:
          typeof original.profileId === 'string' ? original.profileId : targetPage?.profileId
      })
      if (page.worktreeId) {
        host.notifyHeadlessBrowserSessionTabsChanged?.(page.worktreeId)
      }
      return this.tabs.rewriteResult(result)
    }
    const rewritten = this.tabs.rewriteResult(result)
    syncSidecarTabMetadata(host, this.tabs, targetPage, rewritten)
    return rewritten
  }
}
