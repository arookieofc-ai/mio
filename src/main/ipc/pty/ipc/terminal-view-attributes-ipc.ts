import {
  getTerminalViewerColors,
  seedTerminalViewerColors,
  setTerminalViewerColorsListener
} from '../../../runtime/terminal/view/terminal-view-attribute-store'
import { resolveConfiguredTerminalColors } from '../../../../shared/terminal-themes/terminal-theme-selection'
import { publishColorQueryReplyColors } from '../provider/registry'
import type { PtyIpcSession } from '../session'

export function installTerminalViewAttributesIpc(
  session: Pick<PtyIpcSession, 'getSettings' | 'options'>
): void {
  setTerminalViewerColorsListener(publishColorQueryReplyColors)
  const settings = session.getSettings?.()
  // Answer with saved theme before any viewer push, including headless hosts that may never get one.
  if (settings) {
    seedTerminalViewerColors(
      resolveConfiguredTerminalColors(settings, session.options?.systemPrefersDark?.() ?? true)
    )
  }
  const current = getTerminalViewerColors()
  if (current) {
    publishColorQueryReplyColors(current)
  }
}
