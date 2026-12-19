import type { RuntimeBrowserClientPlacement } from '../../../../shared/browser/client-hosting/runtime-browser-placement'

export const DEFAULT_MAX_RUNTIME_BROWSER_PAGES = 256
export const MAX_IDENTITY_LENGTH = 256

export type RuntimeBrowserClientPage = Readonly<{
  browserPageId: string
  workspaceId: string
  browserProfileId: string
  executionHostKey: string
  placement: RuntimeBrowserClientPlacement
  /** Retain paired-device identity after lease loss so returning hosts can authenticate page recovery. */
  pairedDeviceId?: string
  url: string
  title: string
  /** Main-frame HTTP status; null when absent or non-HTTP. */
  httpStatus?: number | null
  loading: boolean
  canGoBack: boolean
  canGoForward: boolean
  active: boolean
  metadataRevision: number
}>

export type RuntimeBrowserClientPageInput = Pick<
  RuntimeBrowserClientPage,
  | 'browserPageId'
  | 'workspaceId'
  | 'browserProfileId'
  | 'executionHostKey'
  | 'placement'
  | 'url'
  | 'loading'
  | 'active'
> &
  Partial<
    Pick<
      RuntimeBrowserClientPage,
      | 'pairedDeviceId'
      | 'title'
      | 'httpStatus'
      | 'canGoBack'
      | 'canGoForward'
      | 'metadataRevision'
    >
  >

export type RuntimeBrowserPageUpdate = Partial<
  Pick<
    RuntimeBrowserClientPage,
    'url' | 'title' | 'httpStatus' | 'loading' | 'canGoBack' | 'canGoForward'
  >
>

export type RuntimeBrowserPageMetadata = Pick<
  RuntimeBrowserClientPage,
  'url' | 'title' | 'loading' | 'canGoBack' | 'canGoForward' | 'metadataRevision'
> & { httpStatus?: number | null }
