import { useEffect } from 'react'
import { useConfirmationDialog } from '@/components/dismiss/confirmation/confirmation-dialog-context'
import { registerUncHostConfirmationHandler } from '@/lib/files/access/unc-host-confirmation'
import { formatUncHostForDisplay } from '../../../../shared/file-access/unc-host'
import type { UncHostConfirmDecision } from '../../../../shared/file-access/unc-host'
import { translate } from '@/i18n/i18n'

/**
 * Bridges the host-approval request to the in-app confirmation dialog. Opening an external
 * Windows share can leak SMB sign-in credentials, so it is always an explicit choice.
 */
export function UncHostConfirmationHost(): null {
  const confirm = useConfirmationDialog()
  useEffect(() => {
    return registerUncHostConfirmationHandler(async (rawHost): Promise<UncHostConfirmDecision> => {
      const host = formatUncHostForDisplay(rawHost) || rawHost
      let alwaysAllow = false
      const accepted = await confirm({
        surface: 'security',
        title: translate('shell.uncConfirm.title', 'Open file on network share \\\\{{host}}?', {
          host
        }),
        description: translate(
          'shell.uncConfirm.detail',
          'Windows may send your sign-in credentials to {{host}}. Only continue if you trust this server.',
          { host }
        ),
        confirmLabel: translate('shell.uncConfirm.open', 'Open'),
        cancelLabel: translate('shell.uncConfirm.cancel', 'Cancel'),
        initialFocus: 'cancel',
        dontAskAgain: {
          label: translate('shell.uncConfirm.alwaysAllow', 'Always allow {{host}}', { host }),
          onConfirmed: () => {
            alwaysAllow = true
          }
        }
      })
      if (!accepted) {
        return 'cancel'
      }
      return alwaysAllow ? 'always-allow' : 'allow-once'
    })
  }, [confirm])
  return null
}
