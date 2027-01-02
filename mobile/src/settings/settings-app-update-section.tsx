import { useEffect, useState } from 'react'
import {
  appUpdateChecker,
  canCheckForAppUpdates,
  openAppUpdate,
  useAppUpdateState
} from '../app-update/app-update-runtime'
import { AppUpdateSettingsRows, type AppUpdateCheckRowStatus } from './app-update-settings-rows'
import { useMobileTranslation } from '../i18n/use-mobile-translation'

const CHECK_RESULT_VISIBLE_MS = 3000
const RELATIVE_TIME_TICK_MS = 60_000

export function SettingsAppUpdateSection() {
  const t = useMobileTranslation()
  const state = useAppUpdateState()
  const [result, setResult] = useState<'up-to-date' | 'failed' | null>(null)
  const [updateError, setUpdateError] = useState<string | null>(null)
  // Tick only when the relative label can age past just now.
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), RELATIVE_TIME_TICK_MS)
    return () => clearInterval(tick)
  }, [])

  useEffect(() => {
    if (result === null) {
      return
    }
    const hide = setTimeout(() => setResult(null), CHECK_RESULT_VISIBLE_MS)
    return () => clearTimeout(hide)
  }, [result])

  const runCheck = () => {
    setResult(null)
    void appUpdateChecker.checkNow().then((outcome) => {
      setResult(outcome === 'available' ? null : outcome)
    })
  }

  const openUpdate = async (url: string) => {
    setUpdateError(null)
    if (!(await openAppUpdate(url))) {
      setUpdateError(
        t(
          'settings.appUpdateSettingsRows.openFailed',
          'Could not open the update page. Tap the update row to try again.'
        )
      )
    }
  }

  const checkStatus: AppUpdateCheckRowStatus = state.checking ? 'checking' : (result ?? 'idle')
  return (
    <AppUpdateSettingsRows
      available={state.available}
      lastCheckedAt={state.lastCheckedAt}
      now={now}
      checkStatus={checkStatus}
      onUpdate={openUpdate}
      updateError={updateError}
      onCheck={canCheckForAppUpdates ? runCheck : undefined}
    />
  )
}
