import type { NativeChatMioStopSay } from '../../../../../../src/shared/native-chat/transcript/continuation/native-chat-mio-stop-words'
import type { Translate } from '../../../../i18n/mobile-i18n'

export function nativeChatMioStopSay(t: Translate): NativeChatMioStopSay {
  return (id, machine) => {
    const copy = {
      update: () =>
        t(
          'chat.mioStop.update',
          'Mio on {{machine}} restarted for an update while this response was in progress.',
          { machine }
        ),
      quit: () =>
        t(
          'chat.mioStop.quit',
          'Mio on {{machine}} was closed while this response was in progress.',
          { machine }
        ),
      crash: () =>
        t(
          'chat.mioStop.crash',
          'Mio on {{machine}} stopped unexpectedly while this response was in progress.',
          { machine }
        ),
      remote: () =>
        t(
          'chat.mioStop.remote',
          'Mio on {{machine}} stopped while this response was in progress.',
          { machine }
        ),
      canContinue: () => t('chat.mioStop.canContinue', 'You can continue in this conversation.'),
      unnamedServer: () => t('chat.mioStop.unnamedServer', 'the remote server')
    }
    return copy[id]()
  }
}
