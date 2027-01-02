import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store/index'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from '../../../ui/dialog'
import { RuntimeHostAccessForm } from '../../../runtime-access/RuntimeHostAccessForm'
import type { RuntimeHostAccessFailure } from '../../../runtime-access/RuntimeHostAccessFailureAlert'

type RuntimeAddServerDialogProps = {
  open: boolean
  name: string
  accessLink: string
  busy: boolean
  failure: RuntimeHostAccessFailure | null
  onNameChange: (value: string) => void
  onAccessLinkChange: (value: string) => void
  onClose: () => void
  onCloseAutoFocus: (event: Event) => void
  onSubmit: (allowLoopback: boolean, allowReversePeer: boolean) => void
}

export function RuntimeAddServerDialog(props: RuntimeAddServerDialogProps): React.JSX.Element {
  const { onClose } = props
  const t = useTranslate()
  const takenNames = useAppStore((state) => state.runtimeEnvironments)
  return (
    <Dialog
      open={props.open}
      onOpenChange={(next) => {
        if (!next) {
          onClose()
        }
      }}
    >
      <DialogContent scrollable onCloseAutoFocus={props.onCloseAutoFocus}>
        <DialogHeader>
          <DialogTitle>
            {t('auto.components.settings.serverList.addTitle', 'Add server')}
          </DialogTitle>
          <DialogDescription>
            {t(
              'auto.components.settings.serverList.addDescriptionShort',
              'Paste the access link from Share this computer on the other machine.'
            )}
          </DialogDescription>
        </DialogHeader>
        <RuntimeHostAccessForm
          name={props.name}
          takenNames={takenNames}
          accessLink={props.accessLink}
          busy={props.busy}
          failure={props.failure}
          onNameChange={props.onNameChange}
          onAccessLinkChange={props.onAccessLinkChange}
          onCancel={onClose}
          onSubmit={props.onSubmit}
        />
      </DialogContent>
    </Dialog>
  )
}
