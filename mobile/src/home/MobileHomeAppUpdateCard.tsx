import { undismissedAppUpdate } from '../app-update/app-update-checker'
import {
  appUpdateChecker,
  isRetiredGithubAndroidApp,
  openAppUpdate,
  useAppUpdateState
} from '../app-update/app-update-runtime'
import { AppUpdateCard } from './AppUpdateCard'
import { useState } from 'react'
import { useMobileTranslation } from '../i18n/use-mobile-translation'

export function MobileHomeAppUpdateCard() {
  const t = useMobileTranslation()
  const [updateError, setUpdateError] = useState<string | null>(null)
  const available = undismissedAppUpdate(useAppUpdateState())
  // The Play move card takes its place on the retired GitHub app.
  if (!available || isRetiredGithubAndroidApp) {
    return null
  }
  const openUpdate = async () => {
    setUpdateError(null)
    if (!(await openAppUpdate(available.url))) {
      setUpdateError(
        t(
          'home.appUpdateCard.openFailed',
          'Could not open the update page. Tap Update to try again.'
        )
      )
    }
  }
  return (
    <AppUpdateCard
      version={available.version}
      onPress={() => void openUpdate()}
      onDismiss={() => appUpdateChecker.dismiss(available.version)}
      error={updateError}
    />
  )
}
