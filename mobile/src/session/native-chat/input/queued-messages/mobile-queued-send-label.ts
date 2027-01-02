import { CircleStop, CornerDownRight, Send } from 'lucide-react-native'
import type { Translate } from '../../../../i18n/mobile-i18n'

export function mobileQueuedSendLabel(
  t: Translate,
  action: 'interrupt' | 'steer' | 'send',
  returned = false
) {
  switch (action) {
    case 'interrupt':
      return {
        label: t('session.queuedMessageCardRow.interrupt', 'Interrupt & send'),
        hint: t(
          'session.queuedMessageCardRow.interruptHint',
          "Stop the agent's current turn and send this message now"
        ),
        Icon: CircleStop
      }
    case 'steer':
      return {
        label: t('session.queuedMessageCardRow.steer', 'Steer'),
        hint: t('session.queuedMessageCardRow.steerHint', 'Submit without interrupting the model'),
        Icon: CornerDownRight
      }
    case 'send':
      return {
        label: t('session.queuedMessageCardRow.send', 'Send'),
        hint: returned
          ? t('session.queuedMessageCardRow.sendAgainHint', 'Send this message again')
          : t('session.queuedMessageCardRow.sendHint', 'Send this message'),
        Icon: Send
      }
  }
}
