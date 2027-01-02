import { toast } from 'sonner'
import { emitBrowserCookieImportToast } from '@/lib/browser/cookies/browser-cookie-import-toast'
import { browserCookieImportFailureText } from '@/lib/browser/cookies/browser-cookie-import-error-copy'
import type { BrowserSshPageCookieImportRoute } from '@/store/slices/browser/browser-slice-contract'
import { useAppStore } from '../../../../store/index'
import {
  DropdownMenuItem,
  DropdownMenuPortal,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger
} from '../../../ui/dropdown-menu'
import { BrowserCookieImportDisclosure } from './BrowserCookieImportDisclosure'
import { BrowserCookieImportMachineNotice } from './BrowserCookieImportMachineNotice'

export type DetectedBrowserImportOption = {
  family: string
  label: string
  profiles: { name: string; directory: string }[]
  selectedProfile: string
}

type ImportCookiesFromBrowserFn = ReturnType<
  typeof useAppStore.getState
>['importCookiesFromBrowser']
type ImportCookiesToProfileFn = ReturnType<typeof useAppStore.getState>['importCookiesToProfile']

export async function importBrowserCookiesWithToast({
  profileId,
  browserFamily,
  browserProfile,
  detectedBrowsers,
  importFromBrowser = (id, family, profile) =>
    useAppStore.getState().importCookiesFromBrowser(id, family, profile),
  formatSuccess
}: {
  profileId: string
  browserFamily: string
  browserProfile?: string
  detectedBrowsers: readonly Pick<DetectedBrowserImportOption, 'family' | 'label'>[]
  importFromBrowser?: ImportCookiesFromBrowserFn
  formatSuccess: (args: {
    importedCookies: number
    browserLabel: string
    browserProfile?: string
  }) => string
}): Promise<void> {
  const result = await importFromBrowser(profileId, browserFamily, browserProfile)
  if (result.ok) {
    const browser = detectedBrowsers.find((entry) => entry.family === browserFamily)
    emitBrowserCookieImportToast(
      result.summary,
      formatSuccess({
        importedCookies: result.summary.importedCookies,
        browserLabel: browser?.label ?? browserFamily,
        browserProfile
      }),
      result
    )
    return
  }
  toast.error(browserCookieImportFailureText(result))
}

export async function importFileCookiesWithToast({
  profileId,
  importFromFile = (id) => useAppStore.getState().importCookiesToProfile(id),
  formatSuccess
}: {
  profileId: string
  importFromFile?: ImportCookiesToProfileFn
  formatSuccess: (importedCookies: number) => string
}): Promise<void> {
  const result = await importFromFile(profileId)
  if (result.ok) {
    emitBrowserCookieImportToast(
      result.summary,
      formatSuccess(result.summary.importedCookies),
      result
    )
    return
  }
  if (result.reason !== 'canceled') {
    toast.error(browserCookieImportFailureText(result))
  }
}

export function BrowserCookieImportMenuItems({
  detectedBrowsers,
  fromBrowserLabel,
  fromFileLabel,
  onImportFromBrowser,
  onImportFromFile,
  settingsSshRoute,
  subContentMenuId
}: {
  detectedBrowsers: readonly DetectedBrowserImportOption[]
  fromBrowserLabel: (label: string) => string
  fromFileLabel: string
  onImportFromBrowser: (browserFamily: string, browserProfile?: string) => void
  onImportFromFile: () => void
  settingsSshRoute?: BrowserSshPageCookieImportRoute | null
  subContentMenuId?: string
}): React.JSX.Element {
  return (
    <>
      <BrowserCookieImportMachineNotice settingsSshRoute={settingsSshRoute} />
      {detectedBrowsers.map((browser) =>
        browser.profiles.length > 1 ? (
          <DropdownMenuSub key={browser.family}>
            <DropdownMenuSubTrigger>{fromBrowserLabel(browser.label)}</DropdownMenuSubTrigger>
            <DropdownMenuPortal>
              <DropdownMenuSubContent
                {...(subContentMenuId ? { 'data-browser-page-menu-id': subContentMenuId } : {})}
              >
                {browser.profiles.map((profile) => (
                  <DropdownMenuItem
                    key={profile.directory}
                    onSelect={() => onImportFromBrowser(browser.family, profile.directory)}
                  >
                    {profile.name}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuSubContent>
            </DropdownMenuPortal>
          </DropdownMenuSub>
        ) : (
          <DropdownMenuItem
            key={browser.family}
            onSelect={() => onImportFromBrowser(browser.family)}
          >
            {fromBrowserLabel(browser.label)}
          </DropdownMenuItem>
        )
      )}
      {detectedBrowsers.length > 0 ? <DropdownMenuSeparator /> : null}
      <DropdownMenuItem onSelect={onImportFromFile}>{fromFileLabel}</DropdownMenuItem>
      <BrowserCookieImportDisclosure />
    </>
  )
}
