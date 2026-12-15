import { translate } from '@/i18n/i18n'
import { copyClipboardText } from '@/lib/clipboard/copy-clipboard-text'

export function copyBrowserAnnotationsPrompt(prompt: string, onCopied: () => void): Promise<void> {
  return copyClipboardText({
    text: prompt,
    failureMessage: translate('browser.grabToast.copyFailed', "Couldn't copy")
  }).then((copied) => {
    if (copied) {
      onCopied()
    }
  })
}
