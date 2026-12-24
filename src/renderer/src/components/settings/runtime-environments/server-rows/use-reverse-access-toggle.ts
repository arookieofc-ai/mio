import { useState } from 'react'
import { toast } from 'sonner'
import type { PublicKnownRuntimeEnvironment } from '../../../../../../shared/remote-runtime/host-catalog/runtime-environments'
import { useTranslate, type Translate } from '@/i18n/use-translate'

async function applyReverseAccessToggle(args: {
  environment: PublicKnownRuntimeEnvironment
  t: Translate
  onChanged?: () => void
  setBusy: (busy: boolean) => void
}): Promise<void> {
  const setReverseAccess = window.api.runtimeEnvironments.setReverseAccess
  if (!setReverseAccess) {
    return
  }
  const next = args.environment.allowReversePeer !== true
  args.setBusy(true)
  try {
    await setReverseAccess({ selector: args.environment.id, allowReversePeer: next })
    args.onChanged?.()
    toast.success(
      next
        ? args.t(
            'auto.components.settings.serverList.reverseAccessEnabled',
            'Enabled bidirectional access for {{value0}}.',
            { value0: args.environment.name }
          )
        : args.t(
            'auto.components.settings.serverList.reverseAccessDisabled',
            'Disabled reverse access for {{value0}}.',
            { value0: args.environment.name }
          )
    )
  } catch (error) {
    toast.error(
      error instanceof Error
        ? error.message
        : args.t(
            'auto.components.settings.serverList.reverseAccessFailed',
            'Failed to update bidirectional access.'
          )
    )
  } finally {
    args.setBusy(false)
  }
}

export function useReverseAccessToggle(
  environment: PublicKnownRuntimeEnvironment,
  onChanged?: () => void
) {
  const t = useTranslate()
  const [togglingReverseAccess, setTogglingReverseAccess] = useState(false)

  const toggleReverseAccess = (): Promise<void> =>
    applyReverseAccessToggle({
      environment,
      t,
      onChanged,
      setBusy: setTogglingReverseAccess
    })

  return { togglingReverseAccess, toggleReverseAccess }
}
