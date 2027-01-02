import type { BrowserPageCreationPlacement } from '../../../../shared/browser/client-hosting/browser-client-host-placement'
import type { GoogleCookieClearResult } from '../../../../shared/browser/cookies/browser-google-cookie-clear'
import type {
  BrowserDetectProfilesResult,
  BrowserProfileClearDefaultCookiesResult,
  BrowserProfileCreateResult,
  BrowserProfileDeleteResult,
  BrowserProfileImportFromBrowserResult,
  BrowserProfileListResult,
  BrowserProfileSetDefaultResult,
  BrowserTabAnnotationsResult,
  BrowserTabCurrentResult,
  BrowserTabListResult,
  BrowserTabProfileCloneResult,
  BrowserTabProfileShowResult,
  BrowserTabSetProfileResult,
  BrowserTabShowResult,
  BrowserTabSwitchResult
} from '../../../../shared/browser/runtime/runtime-browser-contracts'
import type { BrowserTabSplitDirection } from '../../../../shared/browser/workspaces/browser-tab-split-direction'
import type { BrowserCertificateProceedResult } from '../../../../shared/browser/workspaces/browser-workspace-types'
import type { RuntimeNavigationTarget } from '../../../../shared/remote-runtime/session-graph/runtime-navigation'
import type { BrowserClientPageCaller } from '../client-pages/browser-client-page-opening'
import type {
  BrowserAnswerAdmission,
  BrowserCommandTargetParams
} from '../commands/browser-command-contracts'

type BrowserTabCreateRequest = {
  url?: string
  worktree?: string
  page?: string
  profileId?: string
  waitForRegistration?: boolean
  activate?: boolean
  navigation?: RuntimeNavigationTarget
  targetGroupId?: string
  placement?: BrowserPageCreationPlacement
  split?: BrowserTabSplitDirection
  splitFromTabId?: string
}

type BrowserTabCreateCaller = BrowserClientPageCaller & { opensPageLink?: boolean }

type ProfileTarget = { profileId: string } & BrowserCommandTargetParams

export type BrowserTabCommands = {
  browserTabList(params: { worktree?: string }): Promise<BrowserTabListResult>
  browserProceedCertificate(
    params: { challengeId: string } & BrowserCommandTargetParams,
    admit?: BrowserAnswerAdmission
  ): Promise<BrowserCertificateProceedResult>
  browserTabShow(params: { page: string; worktree?: string }): Promise<BrowserTabShowResult>
  browserTabCurrent(params: { worktree?: string }): Promise<BrowserTabCurrentResult>
  browserTabAnnotations(params: {
    page?: string
    worktree?: string
  }): Promise<BrowserTabAnnotationsResult>
  browserTabSwitch(
    params: {
      index?: number
      focus?: boolean
    } & BrowserCommandTargetParams
  ): Promise<BrowserTabSwitchResult>
  browserTabCreate(
    params: BrowserTabCreateRequest,
    caller?: BrowserTabCreateCaller
  ): Promise<{ browserPageId: string }>
  browserOpenUrlOnClient(
    params: {
      url: string
      worktree: string
    },
    options?: { signal?: AbortSignal }
  ): Promise<{ browserPageId: string }>
  browserTabClose(params: {
    index?: number
    page?: string
    worktree?: string
  }): Promise<{ closed: boolean }>

  browserTabSetProfile(params: ProfileTarget): Promise<BrowserTabSetProfileResult>
  browserTabProfileShow(params: {
    page: string
    worktree?: string
  }): Promise<BrowserTabProfileShowResult>
  browserTabProfileClone(params: ProfileTarget): Promise<BrowserTabProfileCloneResult>
  browserProfileList(): Promise<BrowserProfileListResult>
  browserProfileCreate(params: {
    label: string
    scope: 'isolated' | 'imported'
  }): Promise<BrowserProfileCreateResult>
  browserProfileDelete(params: { profileId: string }): Promise<BrowserProfileDeleteResult>
  browserProfileSetDefault(params: {
    profileId: string | null
  }): Promise<BrowserProfileSetDefaultResult>
  browserProfileDetectBrowsers(): Promise<BrowserDetectProfilesResult>
  browserProfileImportFromBrowser(params: {
    profileId: string
    browserFamily: string
    browserProfile?: string
    supportsPartitionSkippedCookies?: true
  }): Promise<BrowserProfileImportFromBrowserResult>
  browserProfileClearGoogleCookies(params: {
    profileId: string
    executorRuntimeId: string
  }): Promise<GoogleCookieClearResult>
  browserProfileClearDefaultCookies(): Promise<BrowserProfileClearDefaultCookiesResult>
}
