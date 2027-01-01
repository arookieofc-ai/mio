import { Import, Loader2, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import type {
  BrowserCookieImportSummary,
  BrowserSessionProfile
} from '../../../../../../shared/browser/workspaces/browser-workspace-types'
import { Button } from '../../../ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '../../../ui/dropdown-menu'
import {
  BrowserCookieImportMenuItems,
  importBrowserCookiesWithToast,
  importFileCookiesWithToast,
  type DetectedBrowserImportOption
} from './BrowserCookieImportMenuItems'
import type { BrowserSshPageCookieImportRoute } from '@/store/slices/browser/browser-slice-contract'
import { useAppStore } from '../../../../store/index'
import '../../../../../../shared/mio-profiles/constants'
import { BROWSER_FAMILY_LABELS } from '../../../../../../shared/browser/browser-family-labels'
import { useTranslate } from '@/i18n/use-translate'
import { translateBrowserSessionProfileLabel } from '@/lib/browser/profiles/browser-session-profile-label'

export type BrowserProfileRowProps = {
  profile: BrowserSessionProfile
  detectedBrowsers: DetectedBrowserImportOption[]
  importState: {
    profileId: string
    status: 'idle' | 'importing' | 'success' | 'error'
    summary: BrowserCookieImportSummary | null
    error: string | null
  } | null
  isActive: boolean
  onSelect: () => void
  /** Settings' selected host when it is an SSH host: imports fill that host's jar. */
  sshRoute?: BrowserSshPageCookieImportRoute | null
}

export function BrowserProfileRow({
  profile,
  detectedBrowsers,
  importState,
  isActive,
  onSelect,
  sshRoute = null
}: BrowserProfileRowProps): React.JSX.Element {
  const t = useTranslate()
  const isImporting = importState?.profileId === profile.id && importState.status === 'importing'
  const fetchDetectedBrowsers = useAppStore((s) => s.fetchDetectedBrowsers)

  const handleImportFromBrowser = async (
    browserFamily: string,
    browserProfile?: string
  ): Promise<void> =>
    importBrowserCookiesWithToast({
      profileId: profile.id,
      browserFamily,
      browserProfile,
      detectedBrowsers,
      formatSuccess: ({ importedCookies, browserLabel, browserProfile: importedProfile }) =>
        importedProfile
          ? t(
              'auto.components.settings.BrowserProfileRow.a3f8c2d1e0b4',
              'Imported {{value0}} cookies from {{value1}} ({{value2}}) into {{value3}}.',
              {
                value0: importedCookies,
                value1: browserLabel,
                value2: importedProfile,
                value3: translateBrowserSessionProfileLabel(profile.label, profile.id)
              }
            )
          : t(
              'auto.components.settings.BrowserProfileRow.b4e9d3f2a1c5',
              'Imported {{value0}} cookies from {{value1}} into {{value2}}.',
              {
                value0: importedCookies,
                value1: browserLabel,
                value2: translateBrowserSessionProfileLabel(profile.label, profile.id)
              }
            )
    })

  const handleImportFromFile = async (): Promise<void> =>
    importFileCookiesWithToast({
      profileId: profile.id,
      formatSuccess: (importedCookies) =>
        t(
          'auto.components.settings.BrowserProfileRow.b4c167764d',
          'Imported {{value0}} cookies from file into {{value1}}.',
          {
            value0: importedCookies,
            value1: translateBrowserSessionProfileLabel(profile.label, profile.id)
          }
        )
    })

  const sourceLabel = profile.source
    ? `${BROWSER_FAMILY_LABELS[profile.source.browserFamily] ?? profile.source.browserFamily}${profile.source.profileName ? ` (${profile.source.profileName})` : ''}`
    : t('auto.components.settings.BrowserProfileRow.796d846483', 'No cookies imported')

  // Use role=button because nested dropdown/trash buttons make a native button invalid and trigger hydration warnings.
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onSelect()
        }
      }}
      className={`flex w-full items-center gap-3 rounded-md border px-3 py-2.5 text-left transition-colors cursor-pointer ${
        isActive
          ? 'border-foreground/20 bg-accent/15'
          : 'border-border/70 hover:border-border hover:bg-accent/8'
      }`}
    >
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="truncate text-sm font-medium">
            {translateBrowserSessionProfileLabel(profile.label, profile.id)}
          </span>
          {isActive ? (
            <span className="shrink-0 rounded border border-border/50 px-1.5 text-[10px] font-medium leading-4 text-foreground/80">
              {t('auto.components.settings.BrowserProfileRow.c29648fe5b', 'Active')}
            </span>
          ) : null}
        </div>
        <p className="truncate text-[11px] text-muted-foreground">{sourceLabel}</p>
      </div>
      <div className="flex shrink-0 items-center gap-1" onClick={(e) => e.stopPropagation()}>
        <DropdownMenu
          onOpenChange={(open) => {
            if (open) {
              // Probe profile folders only when import opens; macOS treats them as protected app data.
              void fetchDetectedBrowsers()
            }
          }}
        >
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="xs"
              className="h-6 gap-1 px-1.5 text-[11px] text-muted-foreground"
              disabled={isImporting}
            >
              {isImporting ? (
                <Loader2 className="size-3 animate-spin" />
              ) : (
                <Import className="size-3" />
              )}
              {t('auto.components.settings.BrowserProfileRow.80bffd32bf', 'Import cookies')}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <BrowserCookieImportMenuItems
              detectedBrowsers={detectedBrowsers}
              settingsSshRoute={sshRoute}
              fromBrowserLabel={(label) =>
                t('auto.components.settings.BrowserProfileRow.c5a273a809', 'From {{value0}}', {
                  value0: label
                })
              }
              fromFileLabel={t(
                'auto.components.settings.BrowserProfileRow.bd7d68f138',
                'From file…'
              )}
              onImportFromBrowser={(family, dir) => void handleImportFromBrowser(family, dir)}
              onImportFromFile={() => void handleImportFromFile()}
            />
          </DropdownMenuContent>
        </DropdownMenu>
        {/* An SSH host shows this computer's profiles; removing one there would delete it everywhere. */}
        {profile.scope === 'default' || sshRoute ? null : (
          <Button
            variant="ghost"
            size="icon"
            className="size-7 text-muted-foreground hover:text-destructive"
            onClick={async () => {
              const ok = await useAppStore.getState().deleteBrowserSessionProfile(profile.id)
              if (ok) {
                toast.success(
                  t(
                    'auto.components.settings.BrowserProfileRow.8e636cae25',
                    'Profile "{{value0}}" removed.',
                    { value0: translateBrowserSessionProfileLabel(profile.label, profile.id) }
                  )
                )
              }
            }}
          >
            <Trash2 className="size-3" />
          </Button>
        )}
      </div>
    </div>
  )
}
