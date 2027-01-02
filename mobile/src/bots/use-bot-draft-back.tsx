import { useState } from 'react'
import { ConfirmModal } from '../components/sheets/ConfirmModal'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { useRouteShown } from '../navigation/route-shown'
import { useBackClaim } from '../navigation/use-back-claim'
import { useSessionLeaveGuard } from '../session/session-leave-guard'

/** Asks before leaving a bot form with unsaved changes via Back or wide-screen sidebar navigation. */
export function useBotDraftBack(
  dirty: boolean,
  busy: boolean,
  label: string,
  discard: () => void,
  closeClean?: () => void
) {
  const t = useMobileTranslation()
  const shown = useRouteShown()
  const [asking, setAsking] = useState(false)
  const back = () => {
    if (busy && dirty) {
      return true
    }
    if (closeClean) {
      closeClean()
    } else if (dirty) {
      setAsking(true)
    } else {
      return false
    }
    return true
  }
  useBackClaim(dirty || closeClean ? back : null)
  // The list beside the page (an iPad, an opened foldable) replaces it without going through Back.
  useSessionLeaveGuard(dirty && shown ? (destination) => destination !== 'over' && back() : null)
  return {
    back,
    prompt: asking ? (
      <ConfirmModal
        visible
        title={t('automations.mobile.discardChangesTitle', 'Discard changes?')}
        message={label}
        confirmLabel={t('automations.mobile.discard', 'Discard')}
        cancelLabel={t('automations.mobile.keepEditing', 'Keep editing')}
        destructive
        onConfirm={() => {
          setAsking(false)
          discard()
        }}
        onCancel={() => setAsking(false)}
      />
    ) : null
  }
}
