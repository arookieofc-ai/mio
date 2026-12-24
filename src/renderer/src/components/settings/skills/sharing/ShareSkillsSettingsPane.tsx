import { ArrowRight, BookOpen } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useMioProfileAuthStatusRefresh } from '@/components/mio-profiles/use-mio-profile-auth-status-refresh'
import { useTranslate } from '@/i18n/use-translate'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import { useAppStore } from '@/store/index'
import { SettingsSwitchRow } from '../../form-controls/SettingsFormControls'
import { SettingsGroup } from '../../section-layout/SettingsGroup'
import { SettingsUsageGuide, type SettingsUsageStep } from '../../section-layout/SettingsUsageGuide'
import { MioSignInButton, MioSignInWaitNotice } from '../../../mio-profiles/MioSignInProgress'
import { useMioTeamFeatureBlocked } from '@/lib/mio-team-policy'
import { MIO_CLOUD_TEAM_POLICY_FLAGS } from '../../../../../../shared/mio-profiles/mio-cloud-team-policy'

export function ShareSkillsSettingsPane(): React.JSX.Element {
  const t = useTranslate()
  const openSkillsPage = useAppStore((state) => state.openSkillsPage)
  const openSkillsSharedLinks = useAppStore((state) => state.openSkillsSharedLinks)
  const settings = useAppStore((state) => state.settings)
  const updateSettings = useAppStore((state) => state.updateSettings)
  const authStatus = useAppStore((state) => state.mioProfileAuthStatus)
  const signedIn = authStatus?.state === 'connected'
  const isWebClient = isWebClientLocation()
  const teamBlocked = useMioTeamFeatureBlocked(MIO_CLOUD_TEAM_POLICY_FLAGS.skillSharing)
  const agentSharingEnabled = !teamBlocked && settings?.agentSkillSharingEnabled === true

  useMioProfileAuthStatusRefresh()

  const steps: SettingsUsageStep[] = [
    {
      key: 'select',
      title: t('auto.components.settings.shareSkills.selectTitle', 'Select one or more skills'),
      description: t(
        'auto.components.settings.shareSkills.selectDescription',
        'Open Skills, choose Share skills, and select the skills to bundle behind one link.'
      )
    },
    {
      key: 'review',
      title: t('auto.components.settings.shareSkills.reviewTitle', 'Review and publish'),
      description: t(
        'auto.components.settings.shareSkills.reviewDescription',
        'Review included files, scripts, and executables before uploading the immutable bundle.'
      )
    },
    {
      key: 'share',
      title: t('auto.components.settings.shareSkills.copyTitle', 'Copy the unlisted link'),
      description: t(
        'auto.components.settings.shareSkills.copyDescription',
        'Anyone with the link can inspect and install all or selected skills without signing in.'
      )
    },
    {
      key: 'manage',
      title: t('auto.components.settings.shareSkills.manageTitle', 'Manage or revoke links'),
      description: t(
        'auto.components.settings.shareSkills.manageDescription',
        'Revoking blocks future access. Skills already installed on another machine remain there.'
      )
    }
  ]

  return (
    <div className="space-y-8">
      <SettingsGroup
        title={t('auto.components.settings.shareSkills.linkTitle', 'Unlisted skill links')}
        description={t(
          'auto.components.settings.shareSkills.linkDescription',
          'Shared bundles are not searchable or listed in Mio. The link is the credential, so send it only to people you trust.'
        )}
      >
        <SettingsSwitchRow
          label={t(
            'auto.components.settings.shareSkills.allowAgentPublishing',
            'Allow agents and the Mio CLI to publish skill links'
          )}
          description={
            teamBlocked
              ? t('settings.shareSkills.teamDisabled', 'Skill sharing is turned off by your team.')
              : isWebClient
                ? t(
                    'auto.components.settings.shareSkills.allowAgentPublishingWebDescription',
                    'Desktop only. Open Settings → Share Skills on the host device to change this setting.'
                  )
                : t(
                    'auto.components.settings.shareSkills.allowAgentPublishingDescription',
                    'Let commands publish explicitly named installed skills. Skill folders can contain scripts, configuration, or secrets, so this is off by default.'
                  )
          }
          checked={agentSharingEnabled}
          disabled={teamBlocked || isWebClient}
          onChange={() => void updateSettings({ agentSkillSharingEnabled: !agentSharingEnabled })}
        />

        {!isWebClient ? (
          <SettingsSwitchRow
            label={t('auto.components.settings.shareSkills.showButton', 'Show Skills button')}
            description={t(
              'auto.components.settings.shareSkills.showButtonDescription',
              'Show the Skills shortcut in the sidebar.'
            )}
            checked={settings?.showSkillsButton === true}
            onChange={() => void updateSettings({ showSkillsButton: !settings?.showSkillsButton })}
          />
        ) : null}

        {!signedIn ? (
          <section data-settings-row="" className="flex flex-wrap items-center gap-4 py-3">
            <div className="min-w-0 flex-1 space-y-1">
              <h3 className="text-sm font-medium">
                {t('auto.components.settings.shareSkills.signInTitle', 'Sign in to share skills')}
              </h3>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {isWebClient
                  ? t(
                      'auto.components.settings.shareSkills.signInWebDescription',
                      'Publishing and link management are available in the Mio desktop app.'
                    )
                  : t(
                      'auto.components.settings.shareSkills.signInDescription',
                      'Use your Mio account to publish bundles and manage their links. Recipients do not need an account.'
                    )}
              </p>
            </div>
            {!isWebClient ? (
              <MioSignInButton size="sm" disabled={authStatus?.configured !== true}>
                {authStatus?.state === 'reconnect-required'
                  ? t('auto.components.settings.shareSkills.signInAgain', 'Sign in again')
                  : t('auto.components.settings.shareSkills.signIn', 'Sign in to Mio')}
              </MioSignInButton>
            ) : null}
            {!isWebClient ? <MioSignInWaitNotice className="basis-full" /> : null}
          </section>
        ) : null}

        {/* Keep unbounded link inventory on its publishing page; Settings retains the preference and navigation. */}
        {signedIn && !isWebClient ? (
          <section data-settings-row="" className="flex flex-wrap items-center gap-4 py-3">
            <div className="min-w-0 flex-1 space-y-1">
              <h3 className="text-sm font-medium">
                {t('auto.components.settings.shareSkills.activeLinks', 'Active shared links')}
              </h3>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {t(
                  'auto.components.settings.shareSkills.activeLinksDescription',
                  'Only people with a link can open it. Unshare a link to block future inspection and installs.'
                )}
              </p>
            </div>
            <Button type="button" variant="outline" size="sm" onClick={openSkillsSharedLinks}>
              {t('auto.components.settings.shareSkills.57e360b791', 'Manage in skills')}
              <ArrowRight className="size-3.5" />
            </Button>
          </section>
        ) : null}
      </SettingsGroup>

      <SettingsUsageGuide
        title={t('auto.components.settings.shareSkills.howToTitle', 'How to share skills')}
        description={t(
          'auto.components.settings.shareSkills.howToDescription',
          'Publish one skill or a bundle such as a collection of 30 skills behind one link.'
        )}
        steps={steps}
        action={
          isWebClient
            ? undefined
            : {
                title: t('auto.components.settings.shareSkills.c07ba8ab0b', 'Open skills'),
                description: t(
                  'auto.components.settings.shareSkills.openSkillsDescription',
                  'Publish a bundle, install from a link, or manage installed and shared skills.'
                ),
                icon: BookOpen,
                onClick: openSkillsPage
              }
        }
      />
    </div>
  )
}
