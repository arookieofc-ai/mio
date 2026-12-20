import { z } from 'zod'
import { redactBrowserMetadata } from '../../../../shared/browser/browser-metadata-redaction'
import { lazyZodSchema } from '../../../../shared/schema/lazy-zod-schema'
import type { RuntimeMobileSessionBrowserTab } from '../../../../shared/remote-runtime/session-graph/runtime-mobile-session-tab-contracts'
import type { RuntimeBrowserCommandHost } from '../../../runtime/browser/commands/browser-command-contracts'
import {
  publishCreatedBrowserSessionTab,
  publishSwitchedBrowserSessionTab,
  resolveBrowserTabCreateFocus
} from '../../../runtime/browser/tabs/browser-tab-create-publication'
import type {
  ElectronSidecarPage,
  ElectronSidecarPageMetaPatch,
  ElectronSidecarTabRegistry
} from './electron-sidecar-tab-registry'

const SidecarCertificateFailureSchema = lazyZodSchema(() =>
  z.object({
    challengeId: z.string(),
    browserPageId: z.string(),
    errorCode: z.number().nullable(),
    error: z.string(),
    origin: z.string(),
    displayHost: z.string(),
    canProceed: z.boolean(),
    observedAt: z.number()
  })
)

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseCertificateFailure(raw: unknown): ElectronSidecarPage['certificateFailure'] {
  const parsed = raw === null ? null : SidecarCertificateFailureSchema.safeParse(raw)
  return parsed === null ? null : parsed.success ? parsed.data : undefined
}

export function sidecarTabMetaPatch(raw: Record<string, unknown>): ElectronSidecarPageMetaPatch {
  const err = isRecord(raw.loadError) ? raw.loadError : null
  const loadError =
    err &&
    typeof err.code === 'number' &&
    typeof err.description === 'string' &&
    typeof err.validatedUrl === 'string'
      ? { code: err.code, description: err.description, validatedUrl: err.validatedUrl }
      : undefined
  const certificateFailure =
    'certificateFailure' in raw ? parseCertificateFailure(raw.certificateFailure) : undefined
  const httpStatus =
    typeof raw.httpStatus === 'number' &&
    Number.isInteger(raw.httpStatus) &&
    raw.httpStatus > 0 &&
    raw.httpStatus <= 999
      ? raw.httpStatus
      : raw.httpStatus === null
        ? null
        : undefined
  return {
    ...(typeof raw.url === 'string' ? { url: raw.url } : {}),
    ...(typeof raw.title === 'string' ? { title: raw.title } : {}),
    ...(httpStatus !== undefined ? { httpStatus } : {}),
    ...(typeof raw.profileId === 'string' ? { profileId: raw.profileId } : {}),
    ...(typeof raw.loading === 'boolean' ? { loading: raw.loading } : {}),
    ...(typeof raw.canGoBack === 'boolean' ? { canGoBack: raw.canGoBack } : {}),
    ...(typeof raw.canGoForward === 'boolean' ? { canGoForward: raw.canGoForward } : {}),
    ...(typeof raw.faviconUrl === 'string' || raw.faviconUrl === null
      ? { faviconUrl: raw.faviconUrl }
      : {}),
    ...('loadError' in raw ? { loadError } : {}),
    ...(certificateFailure !== undefined ? { certificateFailure } : {})
  }
}

export const SIDECAR_CREATE_STRIPPED_KEYS = [
  'split',
  'splitFromTabId',
  'targetGroupId',
  'afterTabId',
  'browserTabId',
  'navigation',
  'activate'
] as const

export function applySidecarTabMetaPatch(
  page: ElectronSidecarPage,
  patch: ElectronSidecarPageMetaPatch
): boolean {
  let changed = false
  const put = <T>(val: T | undefined, cur: T, assign: (v: T) => void): void => {
    if (val !== undefined && val !== cur) {
      assign(val)
      changed = true
    }
  }
  put(patch.url, page.url, (v) => (page.url = v))
  put(patch.title, page.title, (v) => (page.title = v))
  if ('httpStatus' in patch && page.httpStatus !== patch.httpStatus) {
    page.httpStatus = patch.httpStatus ?? undefined
    changed = true
  }
  put(patch.profileId, page.profileId, (v) => (page.profileId = v))
  put(patch.loading, page.loading, (v) => (page.loading = v))
  put(patch.canGoBack, page.canGoBack, (v) => (page.canGoBack = v))
  put(patch.canGoForward, page.canGoForward, (v) => (page.canGoForward = v))
  if ('faviconUrl' in patch && page.faviconUrl !== patch.faviconUrl) {
    page.faviconUrl = patch.faviconUrl
    changed = true
  }
  if ('loadError' in patch && !sameNullableFields(page.loadError, patch.loadError)) {
    page.loadError = patch.loadError
    changed = true
  }
  if ('certificateFailure' in patch) {
    const nextCert = patch.certificateFailure
      ? { ...patch.certificateFailure, browserPageId: page.publicPageId }
      : patch.certificateFailure
    if (!sameNullableFields(page.certificateFailure, nextCert)) {
      page.certificateFailure = nextCert
      changed = true
    }
  }
  return changed
}

function sameNullableFields(
  a: Record<string, unknown> | null | undefined,
  b: Record<string, unknown> | null | undefined
): boolean {
  if (a === b || !a || !b) {
    return a === b
  }
  const keys = Object.keys(a)
  return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key])
}

/** Retires sidecar browser rows from every host when the sidecar stops or drops pages. */
export function retireSidecarPages(
  hosts: Iterable<RuntimeBrowserCommandHost>,
  pages: readonly ElectronSidecarPage[]
): void {
  for (const page of pages) {
    if (!page.worktreeId) {
      continue
    }
    for (const host of hosts) {
      host.retireRuntimeOwnedBrowserSessionTab?.(page.worktreeId, page.publicPageId)
    }
  }
}

/** Projects live sidecar pages in a workspace as server-hosted session tab rows. */
export function projectSidecarSessionTabs(
  tabs: ElectronSidecarTabRegistry,
  worktreeId: string
): RuntimeMobileSessionBrowserTab[] {
  const activePageId = tabs.activePageId(worktreeId)
  const rows: RuntimeMobileSessionBrowserTab[] = []
  for (const page of tabs.allPages()) {
    if (page.worktreeId !== worktreeId) {
      continue
    }
    rows.push(
      redactBrowserMetadata({
        type: 'browser',
        id: page.publicPageId,
        title: page.title || page.url || 'Browser',
        browserWorkspaceId: page.publicPageId,
        browserPageId: page.publicPageId,
        ...(page.profileId ? { browserProfileId: page.profileId } : {}),
        url: page.url || 'about:blank',
        ...(page.httpStatus !== undefined ? { httpStatus: page.httpStatus } : {}),
        loading: page.loading,
        canGoBack: page.canGoBack,
        canGoForward: page.canGoForward,
        ...(page.faviconUrl !== undefined ? { faviconUrl: page.faviconUrl } : {}),
        ...(page.loadError !== undefined ? { loadError: page.loadError } : {}),
        ...(page.certificateFailure !== undefined
          ? { certificateFailure: page.certificateFailure }
          : {}),
        isActive: page.publicPageId === activePageId
      })
    )
  }
  return rows
}

export async function publishSidecarCreatedTab(
  host: RuntimeBrowserCommandHost,
  worktreeId: string,
  publicPageId: string,
  original: Record<string, unknown>,
  rawCaller: unknown
): Promise<void> {
  const caller = isRecord(rawCaller) ? rawCaller : undefined
  host.notifyHeadlessBrowserSessionTabsChanged?.(worktreeId)
  const nav = original.navigation
  const focus = resolveBrowserTabCreateFocus({
    activate: typeof original.activate === 'boolean' ? original.activate : undefined,
    navigation:
      nav === 'all' || nav === 'caller' || nav === 'clients' || nav === 'host' ? nav : undefined,
    clientKind:
      caller?.clientKind === 'mobile' || caller?.clientKind === 'runtime'
        ? caller.clientKind
        : undefined
  })
  await publishCreatedBrowserSessionTab(host, {
    placementKind: 'offscreen',
    browserPageId: publicPageId,
    worktreeId,
    focus,
    ...(typeof caller?.pairedDeviceId === 'string'
      ? { clientNavigationId: caller.pairedDeviceId }
      : {}),
    ...(caller?.opensPageLink === true ? { opensPageLink: true } : {}),
    ...(typeof original.targetGroupId === 'string' ? { targetGroupId: original.targetGroupId } : {})
  })
}

export async function publishSidecarSwitchedTab(
  host: RuntimeBrowserCommandHost,
  worktreeId: string,
  publicPageId: string,
  focus: boolean | undefined
): Promise<void> {
  await publishSwitchedBrowserSessionTab(host, {
    placementKind: 'client',
    browserPageId: publicPageId,
    worktreeId,
    focus
  })
}

export function syncSidecarTabMetadata(
  host: RuntimeBrowserCommandHost,
  tabs: ElectronSidecarTabRegistry,
  targetPage: ElectronSidecarPage | undefined,
  rewritten: unknown
): void {
  if (!targetPage?.worktreeId || !isRecord(rewritten)) {
    return
  }
  const source = isRecord(rewritten.tab) ? rewritten.tab : rewritten
  if (tabs.updateMetadata(targetPage.publicPageId, sidecarTabMetaPatch(source))) {
    host.notifyHeadlessBrowserSessionTabsChanged?.(targetPage.worktreeId)
  }
}
