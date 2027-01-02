import { Import, Loader2 } from 'lucide-react'
import { Button } from '../../../ui/button'
import {
  BrowserCookieImportMenuItems,
  importBrowserCookiesWithToast,
  importFileCookiesWithToast
} from '../profiles/BrowserCookieImportMenuItems'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '../../../ui/dropdown-menu'
import { useAppStore } from '../../../../store/index'
import { SearchableSetting } from '../../section-layout/SearchableSetting'
import { StepBadge } from '../../setup-guide/SetupStepBadge'
import { getBrowserUsePaneSearchEntries } from './browser-use-search'
import { useTranslate } from '@/i18n/use-translate'

type BrowserUseCookieImportStepProps = {
  cookiesImported: boolean
  profileId: string
  profileLabel: string
  isImporting: boolean
  sourceLabel: string | null
  onConfigureMoreBrowsers?: () => void
}

export function BrowserUseCookieImportStep({
  cookiesImported,
  profileId,
  profileLabel,
  isImporting,
  sourceLabel,
  onConfigureMoreBrowsers
}: BrowserUseCookieImportStepProps): React.JSX.Element {
  const t = useTranslate()
  const detectedBrowsers = useAppStore((s) => s.detectedBrowsers)
  const fetchDetectedBrowsers = useAppStore((s) => s.fetchDetectedBrowsers)

  const handleImportFromBrowser = async (
    browserFamily: string,
    browserProfile?: string
  ): Promise<void> =>
    importBrowserCookiesWithToast({
      profileId,
      browserFamily,
      browserProfile,
      detectedBrowsers,
      formatSuccess: ({ importedCookies, browserLabel, browserProfile: importedProfile }) =>
        t(
          'auto.components.settings.BrowserUsePane.2ea4617e3a',
          'Imported {{value0}} cookies from {{value1}}{{value2}}.',
          {
            value0: importedCookies,
            value1: browserLabel,
            value2: importedProfile ? ` (${importedProfile})` : ''
          }
        )
    })

  const handleImportFromFile = async (): Promise<void> =>
    importFileCookiesWithToast({
      profileId,
      formatSuccess: (importedCookies) =>
        t(
          'auto.components.settings.BrowserUsePane.8f2675c2f3',
          'Imported {{value0}} cookies from file.',
          { value0: importedCookies }
        )
    })

  return (
    <SearchableSetting
      title={t('auto.components.settings.BrowserUsePane.b3e79d1c51', 'Import browser cookies')}
      description={t(
        'auto.components.settings.BrowserUsePane.af8c83ed61',
        'Import cookies from Chrome, Edge, or other browsers so agents can reuse your logins.'
      )}
      keywords={getBrowserUsePaneSearchEntries()[1].keywords}
      className="rounded-xl border border-border/60 bg-card/50 p-4"
    >
      <div className="flex items-start gap-3">
        <StepBadge
          index={2}
          state={cookiesImported ? 'done' : isImporting ? 'in-progress' : 'pending'}
        />
        <div className="min-w-0 flex-1 space-y-1">
          <p className="text-sm font-medium">
            {t('auto.components.settings.BrowserUsePane.b3e79d1c51', 'Import browser cookies')}
          </p>
          <p className="text-xs text-muted-foreground">
            {t(
              'settings.browserUse.importIntoNewTabs',
              'Bring your existing logins into Mio so agents can reach authenticated pages. Imports into {{profile}}, the profile new tabs use.',
              { profile: profileLabel }
            )}
          </p>
          {sourceLabel ? (
            <p className="text-[11px] text-muted-foreground">
              {t(
                'auto.components.settings.BrowserUsePane.112f70adc4',
                'Last imported from {{value0}}',
                { value0: sourceLabel }
              )}
            </p>
          ) : null}
          {onConfigureMoreBrowsers ? (
            <button
              type="button"
              onClick={onConfigureMoreBrowsers}
              className="text-[11px] text-muted-foreground underline underline-offset-2 hover:text-foreground"
            >
              {t('auto.components.settings.BrowserUsePane.67d9a53f47', 'Manage profiles')}
            </button>
          ) : null}
        </div>
        <DropdownMenu
          onOpenChange={(open) => {
            if (open) {
              void fetchDetectedBrowsers()
            }
          }}
        >
          <DropdownMenuTrigger asChild>
            <Button
              variant={cookiesImported ? 'outline' : 'default'}
              size="sm"
              disabled={isImporting}
              className="gap-1.5"
            >
              {isImporting ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Import className="size-3.5" />
              )}
              {cookiesImported
                ? t('auto.components.settings.BrowserUsePane.0462565413', 'Re-import')
                : t('auto.components.settings.BrowserUsePane.2ccfc9cff8', 'Import')}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <BrowserCookieImportMenuItems
              detectedBrowsers={detectedBrowsers}
              fromBrowserLabel={(label) =>
                t('auto.components.settings.BrowserUsePane.5301857d88', 'From {{value0}}', {
                  value0: label
                })
              }
              fromFileLabel={t('auto.components.settings.BrowserUsePane.4ab048c0b8', 'From file…')}
              onImportFromBrowser={(family, dir) => void handleImportFromBrowser(family, dir)}
              onImportFromFile={() => void handleImportFromFile()}
            />
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </SearchableSetting>
  )
}
