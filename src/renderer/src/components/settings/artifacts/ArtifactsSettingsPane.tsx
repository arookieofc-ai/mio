import { Files } from 'lucide-react'
import type { SettingsBinding } from '@/components/settings/form-controls/settings-binding'
import { SettingsSwitchRow } from '../form-controls/SettingsFormControls'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import { SettingsUsageGuide, type SettingsUsageStep } from '../section-layout/SettingsUsageGuide'
import { useMioProfileAuthStatusRefresh } from '@/components/mio-profiles/use-mio-profile-auth-status-refresh'
import { useAppStore } from '@/store/index'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import { useTranslate } from '@/i18n/use-translate'
import { MioSignInButton, MioSignInWaitNotice } from '../../mio-profiles/MioSignInProgress'
import { useMioTeamFeatureBlocked } from '@/lib/mio-team-policy'
import { MIO_CLOUD_TEAM_POLICY_FLAGS } from '../../../../../shared/mio-profiles/mio-cloud-team-policy'

export function ArtifactsSettingsPane({
  settings,
  updateSettings
}: SettingsBinding<Promise<void>>): React.JSX.Element {
  const t = useTranslate()
  const openArtifactsPage = useAppStore((state) => state.openArtifactsPage)
  const authStatus = useAppStore((state) => state.mioProfileAuthStatus)
  const signedIn = authStatus?.state === 'connected'
  // Only the desktop host can grant sharing; web clients mirror it because settings.update excludes this capability.
  const isWebClient = isWebClientLocation()
  const teamBlocked = useMioTeamFeatureBlocked(MIO_CLOUD_TEAM_POLICY_FLAGS.artifactSharing)
  const sharingEnabled = !teamBlocked && settings.artifactSharingEnabled === true

  useMioProfileAuthStatusRefresh()

  const howToSteps: SettingsUsageStep[] = [
    ...(sharingEnabled
      ? []
      : [
          {
            key: 'enable',
            title: t(
              'auto.components.settings.artifacts.enableStepTitle',
              'Enable artifact sharing'
            ),
            description: isWebClient
              ? t(
                  'auto.components.settings.artifacts.enableStepWebDescription',
                  'Open Settings → Artifacts in the Mio desktop app on the host device and enable publishing.'
                )
              : t(
                  'auto.components.settings.artifacts.enableStepDescription',
                  'Turn on “Allow publishing public artifact links” above.'
                )
          }
        ]),
    {
      key: 'share',
      title: t('auto.components.settings.artifacts.shareStepTitle', 'Choose a file to share'),
      description: t(
        'auto.components.settings.artifacts.shareStepDescription',
        'Open an HTML or Markdown file and select Share as artifact, or ask an agent to share it.'
      )
    },
    {
      key: 'link',
      title: t('auto.components.settings.artifacts.linkStepTitle', 'Copy the public link'),
      description: t(
        'auto.components.settings.artifacts.linkStepDescription',
        'After publishing, copy the link and send it to your team.'
      )
    },
    {
      key: 'manage',
      title: t('auto.components.settings.artifacts.manageStepTitle', 'Manage it in Mio'),
      description: t(
        'auto.components.settings.artifacts.manageStepDescription',
        'Open Artifacts from the sidebar to preview or remove links.'
      )
    }
  ]

  return (
    <div className="space-y-8">
      <SettingsGroup>
        <SettingsSwitchRow
          label={t(
            'auto.components.settings.artifacts.allowPublishing',
            'Allow publishing public artifact links'
          )}
          description={
            teamBlocked
              ? t('settings.artifacts.teamDisabled', 'Artifact sharing is turned off by your team.')
              : isWebClient
                ? t(
                    'auto.components.settings.artifacts.allowPublishingWebDescription',
                    'Desktop only. Open Settings → Artifacts on the host device to change this setting.'
                  )
                : t(
                    'auto.components.settings.artifacts.allowPublishingDescription',
                    'Publish HTML and Markdown files as links anyone with the URL can open. Existing links remain until you delete them from Artifacts.'
                  )
          }
          checked={sharingEnabled}
          disabled={isWebClient || teamBlocked}
          onChange={() => void updateSettings({ artifactSharingEnabled: !sharingEnabled })}
        />
        <SettingsSwitchRow
          label={t('auto.components.settings.artifacts.09f41ce46c', 'Show artifacts button')}
          description={t(
            'auto.components.settings.artifacts.showButtonDescription',
            'Show the Artifacts shortcut in the sidebar.'
          )}
          checked={settings.showArtifactsButton === true}
          onChange={() =>
            void updateSettings({ showArtifactsButton: !settings.showArtifactsButton })
          }
        />
        {!signedIn && !teamBlocked ? (
          <section data-settings-row="" className="flex flex-wrap items-center gap-4 py-3">
            <div className="min-w-0 flex-1 space-y-1">
              <h3 className="text-sm font-medium">
                {t('auto.components.settings.artifacts.signInTitle', 'Sign in to share artifacts')}
              </h3>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {t(
                  'auto.components.settings.artifacts.signInDescription',
                  'Use your Mio account to upload artifacts and manage their public links.'
                )}
              </p>
            </div>
            <MioSignInButton size="sm" disabled={authStatus?.configured !== true}>
              {authStatus?.state === 'reconnect-required'
                ? t('auto.components.settings.artifacts.signInAgain', 'Sign in again')
                : t('auto.components.settings.artifacts.signIn', 'Sign in to Mio')}
            </MioSignInButton>
            <MioSignInWaitNotice className="basis-full" />
          </section>
        ) : null}
      </SettingsGroup>
      <SettingsUsageGuide
        title={t('auto.components.settings.artifacts.howToTitle', 'How to use Artifacts')}
        description={
          teamBlocked
            ? undefined
            : sharingEnabled
              ? t(
                  'auto.components.settings.artifacts.howToDescription',
                  'Publish HTML or Markdown files as public links, then share them with your team.'
                )
              : t(
                  'auto.components.settings.artifacts.howToDescriptionDisabled',
                  'Enable artifact sharing above to publish HTML or Markdown files as public links.'
                )
        }
        steps={teamBlocked ? undefined : howToSteps}
        action={{
          title: t('auto.components.settings.artifacts.7b2b114099', 'Open artifacts'),
          description: t(
            'auto.components.settings.artifacts.openArtifactsDescriptionV2',
            'Preview, copy, and manage links shared through your account.'
          ),
          icon: Files,
          onClick: openArtifactsPage
        }}
      />
    </div>
  )
}
