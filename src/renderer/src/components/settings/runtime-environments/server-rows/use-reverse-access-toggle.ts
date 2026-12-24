import { useState } from 'react'
import { toast } from 'sonner'
import type { PublicKnownRuntimeEnvironment } from '../../../../../../shared/remote-runtime/host-catalog/runtime-environments'
import { useTranslate } from '@/i18n/use-translate'

export function useReverseAccessToggle(
  environment: PublicKnownRuntimeEnvironment,
  onChanged?: () => void
) {
  const t = useTranslate()
  const [togglingReverseAccess, setTogglingReverseAccess] = useState(false)

  const toggleReverseAccess = async (): Promise<void> => {
    const setReverseAccess = window.api.runtimeEnvironments.setReverseAccess
    if (!setReverseAccess) {
      return
    }
    const next = environment.allowReversePeer !== true
    setTogglingReverseAccess(true)
    try {
      await setReverseAccess({ selector: environment.id, allowReversePeer: next })
      onChanged?.()
      toast.success(
        next
          ? t(
              'auto.components.settings.serverList.reverseAccessEnabled',
              'Enabled bidirectional access for {{value0}}.',
              { value0: environment.name }
            )
          : t(
              'auto.components.settings.serverList.reverseAccessDisabled',
              'Disabled reverse access for {{value0}}.',
              { value0: environment.name }
            )
      )
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : t(
              'auto.components.settings.serverList.reverseAccessFailed',
              'Failed to update bidirectional access.'
            )
      )
    } finally {
      setTogglingReverseAccess(false)
    }
  }

  return { togglingReverseAccess, toggleReverseAccess }
}
