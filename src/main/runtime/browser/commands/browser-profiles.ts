import { browserCookieImportFailure } from '../../../../shared/browser/cookies/browser-cookie-import-failure-copy'
import type {
  BrowserDetectProfilesResult,
  BrowserProfileCreateResult,
  BrowserProfileDeleteResult,
  BrowserProfileListResult,
  BrowserProfileSetDefaultResult,
  BrowserTabProfileCloneResult,
  BrowserTabProfileShowResult,
  BrowserTabSetProfileResult,
  BrowserProfileClearDefaultCookiesResult,
  BrowserProfileImportFromBrowserResult
} from '../../../../shared/browser/runtime/runtime-browser-contracts'
import { BrowserError } from '../../../browser/browser-error'
import { getRuntimeBrowserDesktopAdapter } from '../installation/runtime-browser-desktop-adapter'
import {
  getRuntimeDesktopSurface,
  type RuntimeDesktopIpcEvent
} from '../../construction/runtime-desktop-surface'
import { randomUUID } from 'node:crypto'
import type {
  BrowserCommandTargetParams,
  RuntimeBrowserCommandHost
} from './browser-command-contracts'
import type { RuntimeBrowserCommandTargets } from './browser-command-targets'
import type { RuntimeBrowserTabCatalog } from '../tabs/browser-tab-catalog'
import type { RuntimeBrowserTabCreation } from '../tabs/browser-tab-creation'
import type { BrowserClientPageOpeningHost } from '../client-pages/browser-client-page-opening'
import { cloneBrowserTabToProfile } from './browser-tab-profile-clone'
import type { RuntimeBrowserClientPlacement } from '../../../../shared/browser/client-hosting/runtime-browser-placement'

export class RuntimeBrowserProfiles {
  constructor(
    private readonly host: Pick<
      RuntimeBrowserCommandHost,
      'getRuntimeId' | 'getAuthoritativeWindow' | 'getAvailableAuthoritativeWindow'
    > &
      BrowserClientPageOpeningHost,
    private readonly targets: Pick<
      RuntimeBrowserCommandTargets,
      'requireAgentBrowserBridge' | 'resolveBrowserCommandTarget'
    >,
    private readonly catalog: Pick<
      RuntimeBrowserTabCatalog,
      'describeBrowserTab' | 'describeClientHostedBrowserTab' | 'resolveClientHostedBrowserPage'
    >,
    private readonly creation: Pick<RuntimeBrowserTabCreation, 'browserTabCreate'>
  ) {}

  async browserTabSetProfile(
    params: {
      profileId: string
    } & BrowserCommandTargetParams
  ): Promise<BrowserTabSetProfileResult> {
    const desktop = getRuntimeBrowserDesktopAdapter()
    const profile =
      desktop.getProfile(params.profileId) ??
      (params.profileId === 'default' ? desktop.getDefaultProfile() : null)
    if (!profile) {
      throw new BrowserError(
        'invalid_argument',
        `Browser profile ${params.profileId} was not found`
      )
    }

    // Resolve client pages first: server-local targets cannot resolve folder workspaces/remote guests.
    const clientPage = await this.catalog.resolveClientHostedBrowserPage(params)
    if (clientPage) {
      const { browserPageId } = clientPage
      if (clientPage.browserProfileId === profile.id) {
        return { browserPageId, profileId: profile.id, profileLabel: profile.label }
      }
      const authority = this.host.getBrowserHostLeaseRegistry()
      const publish = (placement: RuntimeBrowserClientPlacement): void => {
        this.host
          .getRuntimeBrowserPageRegistry()
          .replaceClientPagePlacement(
            browserPageId,
            clientPage.placement,
            placement,
            undefined,
            profile.id
          )
        this.host.notifyHeadlessBrowserSessionTabsChanged?.(clientPage.workspaceId)
      }
      const placement = await authority.switchClientPageProfile(
        {
          authorityRuntimeId: authority.authorityRuntimeId,
          authorityEpoch: authority.authorityEpoch,
          browserPageId,
          browserHostClientId: clientPage.placement.browserHostClientId,
          browserHostGeneration: clientPage.placement.browserHostGeneration,
          pageHostGeneration: clientPage.placement.pageHostGeneration
        },
        { id: profile.id, label: profile.label, scope: profile.scope },
        // Late success still changed the page after the caller timed out.
        publish
      )
      publish(placement)
      return { browserPageId, profileId: profile.id, profileLabel: profile.label }
    }

    const target = await this.targets.resolveBrowserCommandTarget(params)
    const browserPageId =
      target.browserPageId ??
      this.targets.requireAgentBrowserBridge().getActivePageId(target.worktreeId)
    if (!browserPageId) {
      throw new BrowserError('browser_no_tab', 'No browser tab open in this worktree')
    }

    // No-op switches must not tear down/remount the webview.
    const currentProfileId = desktop.getSessionProfileIdForTab(browserPageId) ?? 'default'
    if (currentProfileId === profile.id) {
      return {
        browserPageId,
        profileId: profile.id,
        profileLabel: profile.label
      }
    }

    const win = this.host.getAuthoritativeWindow()
    const requestId = randomUUID()
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        getRuntimeDesktopSurface().removeIpcListener('browser:tabSetProfileReply', handler)
        reject(new Error('Tab profile update timed out'))
      }, 10_000)

      const handler = (
        _event: RuntimeDesktopIpcEvent,
        reply: { requestId: string; error?: string }
      ): void => {
        if (reply.requestId !== requestId) {
          return
        }
        clearTimeout(timer)
        getRuntimeDesktopSurface().removeIpcListener('browser:tabSetProfileReply', handler)
        if (reply.error) {
          reject(new Error(reply.error))
        } else {
          resolve()
        }
      }
      getRuntimeDesktopSurface().onIpc('browser:tabSetProfileReply', handler)
      win.webContents.send('browser:requestTabSetProfile', {
        requestId,
        browserPageId,
        profileId: profile.id,
        sessionPartition: profile.partition
      })
    })

    // Profile changes remount the guest; wait until follow-up commands can use it.
    try {
      await desktop.waitForTabRegistration(browserPageId)
    } catch {
      // Hidden worktrees may register only on their next mount.
    }

    return {
      browserPageId,
      profileId: profile.id,
      profileLabel: profile.label
    }
  }

  async browserTabProfileShow(params: {
    page: string
    worktree?: string
  }): Promise<BrowserTabProfileShowResult> {
    // Client pages live in this runtime's page registry, not in its own browser's tab list.
    const clientPage = await this.catalog.resolveClientHostedBrowserPage(params)
    const tab = clientPage
      ? this.catalog.describeClientHostedBrowserTab(clientPage)
      : this.catalog.describeBrowserTab(
          params.page,
          (await this.targets.resolveBrowserCommandTarget(params)).worktreeId
        )
    return {
      browserPageId: tab.browserPageId,
      worktreeId: tab.worktreeId ?? null,
      profileId: tab.profileId ?? null,
      profileLabel: tab.profileLabel ?? null
    }
  }

  async browserTabProfileClone(
    params: {
      profileId: string
    } & BrowserCommandTargetParams
  ): Promise<BrowserTabProfileCloneResult> {
    return cloneBrowserTabToProfile(
      { host: this.host, targets: this.targets, catalog: this.catalog, creation: this.creation },
      params
    )
  }

  async browserProfileList(): Promise<BrowserProfileListResult> {
    const desktop = getRuntimeBrowserDesktopAdapter()
    const selected = desktop.getDefaultNewTabProfile()
    return {
      profiles: desktop.listProfiles(),
      defaultProfileId: selected.scope === 'default' ? null : selected.id,
      executorRuntimeId: this.host.getRuntimeId()
    }
  }

  async browserProfileSetDefault(params: {
    profileId: string | null
  }): Promise<BrowserProfileSetDefaultResult> {
    const desktop = getRuntimeBrowserDesktopAdapter()
    const profileId = params.profileId === 'default' ? null : params.profileId
    const profile = await desktop.setDefaultProfile(profileId)
    if (!profile) {
      throw new BrowserError(
        'invalid_argument',
        `Browser profile ${params.profileId} was not found`
      )
    }
    return {
      defaultProfileId: profile.id === 'default' ? null : profile.id,
      profileId: profile.id,
      profileLabel: profile.label
    }
  }

  async browserProfileCreate(params: {
    label: string
    scope: 'isolated' | 'imported'
  }): Promise<BrowserProfileCreateResult> {
    return {
      profile: await getRuntimeBrowserDesktopAdapter().createProfile(params.scope, params.label)
    }
  }

  async browserProfileDelete(params: { profileId: string }): Promise<BrowserProfileDeleteResult> {
    return {
      deleted: await getRuntimeBrowserDesktopAdapter().deleteProfile(params.profileId),
      profileId: params.profileId
    }
  }

  async browserProfileDetectBrowsers(): Promise<BrowserDetectProfilesResult> {
    return {
      // Expose display metadata only; retain paths/keychain identifiers on the server.
      browsers: getRuntimeBrowserDesktopAdapter()
        .detectInstalledBrowsers()
        .map((browser) => ({
          family: browser.family,
          label: browser.label,
          profiles: browser.profiles,
          selectedProfile: browser.selectedProfile
        }))
    }
  }

  async browserProfileImportFromBrowser(params: {
    profileId: string
    browserFamily: string
    browserProfile?: string
    supportsPartitionSkippedCookies?: true
  }): Promise<BrowserProfileImportFromBrowserResult> {
    const desktop = getRuntimeBrowserDesktopAdapter()
    const profile = desktop.getProfile(params.profileId)
    if (!profile) {
      return browserCookieImportFailure('profileNotFound')
    }
    if (
      params.browserProfile &&
      (/[/\\]/.test(params.browserProfile) || params.browserProfile.includes('..'))
    ) {
      return browserCookieImportFailure('invalidBrowserProfile')
    }

    const browsers = desktop.detectInstalledBrowsers()
    let browser = browsers.find((candidate) => candidate.family === params.browserFamily)
    if (!browser) {
      return browserCookieImportFailure('browserNotFound')
    }

    if (params.browserProfile && params.browserProfile !== browser.selectedProfile) {
      const reselected = desktop.selectBrowserProfile(browser, params.browserProfile)
      if (!reselected) {
        return browserCookieImportFailure('browserProfileDatabaseMissing', {
          profile: params.browserProfile
        })
      }
      browser = reselected
    }

    const result = await desktop.importCookiesFromBrowser(browser, profile.partition, {
      canReportPartitionSkippedCookies: params.supportsPartitionSkippedCookies === true
    })
    if (!result.ok) {
      return result
    }

    const profileName =
      browser.profiles.find((candidate) => candidate.directory === browser.selectedProfile)?.name ??
      browser.selectedProfile
    desktop.updateProfileSource(params.profileId, {
      browserFamily: browser.family,
      profileName,
      importedAt: Date.now()
    })
    return { ...result, profileId: params.profileId, executorRuntimeId: this.host.getRuntimeId() }
  }

  async browserProfileClearGoogleCookies(params: { profileId: string; executorRuntimeId: string }) {
    return getRuntimeBrowserDesktopAdapter().clearGoogleCookiesForRuntimeProfile(
      params,
      this.host.getRuntimeId()
    )
  }

  async browserProfileClearDefaultCookies(): Promise<BrowserProfileClearDefaultCookiesResult> {
    return { cleared: await getRuntimeBrowserDesktopAdapter().clearDefaultSessionCookies() }
  }
}
