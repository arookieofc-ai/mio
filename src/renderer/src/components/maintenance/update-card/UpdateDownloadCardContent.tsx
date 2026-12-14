import { Minus } from 'lucide-react'
import type { ChangelogData } from '../../../../../shared/updater/update-status-types'
import { getReleaseNotesUrlForVersion } from '../../../../../shared/updater/release-channel'
import { Button } from '../../ui/button'
import { Progress } from '../../ui/progress'
import { useTranslate } from '@/i18n/use-translate'
import { openAppHttpLink } from '@/lib/browser/navigation/app-http-link-open'

import {
  renderUpdateReleaseMedia,
  type UpdateReleaseMediaState
} from './render-update-release-media'

export function UpdateDownloadingContent({
  version,
  percent,
  changelog,
  onCollapse,
  showReleaseNotes,
  ...media
}: {
  version: string
  percent: number
  changelog: ChangelogData | null
  onCollapse: () => void
  showReleaseNotes: boolean
} & UpdateReleaseMediaState): React.JSX.Element {
  const t = useTranslate()
  const release = changelog?.release
  const releaseNotesUrl = release ? release.releaseNotesUrl : getReleaseNotesUrlForVersion(version)
  return (
    <div className="flex flex-col gap-3 p-4">
      <div className="flex items-start justify-between gap-2">
        {release ? (
          <h3 className="text-sm font-semibold">
            {t('auto.components.UpdateCard.f58b5c57a6', 'New:')} {release.title}
          </h3>
        ) : (
          <h3 className="text-sm font-semibold">
            {t('auto.components.UpdateCard.558842597d', 'Downloading Update')}
          </h3>
        )}
        <Button
          variant="ghost"
          size="icon"
          className="size-7 shrink-0 min-w-[44px] min-h-[44px] -m-2"
          onClick={onCollapse}
          aria-label={t('auto.components.UpdateCard.8acbdd3961', 'Minimize to status bar')}
        >
          <Minus className="size-3.5" />
        </Button>
      </div>
      {renderUpdateReleaseMedia(release?.mediaUrl, media)}
      <p className="text-sm text-muted-foreground">
        {release
          ? release.description
          : t('auto.components.UpdateCard.93794ea932', 'Mio v{{value0}} is downloading.', {
              value0: version
            })}
      </p>
      {showReleaseNotes && releaseNotesUrl && (
        <button
          type="button"
          className="text-xs text-muted-foreground underline hover:text-foreground self-start"
          onClick={(event) => openAppHttpLink(releaseNotesUrl, { event })}
        >
          {release
            ? t('auto.components.UpdateCard.aad383aecc', 'Release notes')
            : t('auto.components.UpdateCard.44324ef542', 'Release notes')}
        </button>
      )}
      <div className="flex flex-col gap-2 mt-1">
        <Progress value={percent} className="h-1.5" />
        <p className="text-xs text-muted-foreground">
          {t('auto.components.UpdateCard.downloadingPercent', 'Downloading... {{percent}}%', {
            percent
          })}
        </p>
      </div>
    </div>
  )
}

export function UpdateReadyToInstallContent({
  version,
  requiredByTeam,
  requiredByMio,
  onRestart,
  onClose
}: {
  version: string
  requiredByTeam?: boolean
  requiredByMio?: boolean
  onRestart: () => void
  onClose: () => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <div className="flex flex-col gap-3 p-4">
      <div className="flex items-start justify-between gap-2">
        <h3 className="text-sm font-semibold">
          {t('auto.components.UpdateCard.17412483da', 'Ready to Install')}
        </h3>
        {!requiredByTeam && (
          <Button
            variant="ghost"
            size="icon"
            className="size-7 shrink-0 min-w-[44px] min-h-[44px] -m-2"
            onClick={onClose}
            aria-label={t('auto.components.UpdateCard.8acbdd3961', 'Minimize to status bar')}
          >
            <Minus className="size-3.5" />
          </Button>
        )}
      </div>
      <p className="text-sm text-muted-foreground">
        {requiredByMio
          ? t(
              'updates.emergencyRequired.summary',
              'Mio {{version}} is required. Restart to update.',
              { version }
            )
          : requiredByTeam
            ? t(
                'updates.teamRequired.summary',
                'Your team requires Mio {{version}}. Restart to update.',
                { version }
              )
            : t(
                'auto.components.UpdateCard.6714206e5a',
                "Mio v{{value0}} is downloaded. Restart when you're ready.",
                { value0: version }
              )}
      </p>
      <Button variant="default" size="sm" onClick={onRestart} className="w-full">
        {t('auto.components.UpdateCard.68b235d264', 'Restart to Update')}
      </Button>
    </div>
  )
}
