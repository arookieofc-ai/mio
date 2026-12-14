import type { TerminalColorOverrides } from '../../../../../../shared/terminal-themes/terminal-color-overrides'
import { translate } from '@/i18n/i18n'

function colorOverrideRow(
  key: keyof TerminalColorOverrides,
  label: () => string,
  description: () => string
) {
  return {
    key,
    get label() {
      return label()
    },
    get description() {
      return description()
    }
  }
}

export const COLOR_OVERRIDE_GROUPS: {
  label: string
  keys: { key: keyof TerminalColorOverrides; label: string; description: string }[]
}[] = [
  {
    get label() {
      return translate('auto.components.settings.TerminalWindowSection.cf37ff69f6', 'Base')
    },
    keys: [
      colorOverrideRow(
        'foreground',
        () => translate('auto.components.settings.TerminalWindowSection.79f6bfb76e', 'Foreground'),
        () =>
          translate('auto.components.settings.TerminalWindowSection.026a0b8013', 'Main text color')
      ),
      colorOverrideRow(
        'background',
        () => translate('auto.components.settings.TerminalWindowSection.cc1b2ffeb2', 'Background'),
        () =>
          translate(
            'auto.components.settings.TerminalWindowSection.da64e8f4c1',
            'Terminal background color'
          )
      ),
      colorOverrideRow(
        'cursor',
        () => translate('auto.components.settings.TerminalWindowSection.c9e1fdf42f', 'Cursor'),
        () => translate('auto.components.settings.TerminalWindowSection.cd0700762b', 'Cursor color')
      ),
      colorOverrideRow(
        'cursorAccent',
        () => translate('auto.components.settings.TerminalWindowSection.e3e70efcec', 'Cursor text'),
        () =>
          translate(
            'auto.components.settings.TerminalWindowSection.7f4063076c',
            'Color of text under the cursor (block cursor)'
          )
      ),
      colorOverrideRow(
        'selectionBackground',
        () =>
          translate(
            'auto.components.settings.TerminalWindowSection.cd4ab89dc6',
            'Selection background'
          ),
        () =>
          translate(
            'auto.components.settings.TerminalWindowSection.74d8555f85',
            'Background color of selected text'
          )
      ),
      colorOverrideRow(
        'selectionForeground',
        () =>
          translate(
            'auto.components.settings.TerminalWindowSection.b1dce93161',
            'Selection foreground'
          ),
        () =>
          translate(
            'auto.components.settings.TerminalWindowSection.b2c0857c49',
            'Text color of selected text'
          )
      ),
      colorOverrideRow(
        'bold',
        () => translate('auto.components.settings.TerminalWindowSection.6ec3252c1f', 'Bold text'),
        () => {
          // xterm has no bold color slot (#6032); explain why saved values are not rendered.
          return translate(
            'auto.components.settings.TerminalWindowSection.605a35d600',
            'Not applied by the terminal renderer yet — xterm.js has no bold color slot. A saved value is preserved.'
          )
        }
      )
    ]
  },
  {
    get label() {
      return translate('auto.components.settings.TerminalWindowSection.5bea0a1ca1', 'ANSI normal')
    },
    keys: [
      colorOverrideRow(
        'black',
        () => translate('auto.components.settings.TerminalWindowSection.adfdee23cb', 'Black'),
        () =>
          translate('auto.components.settings.TerminalWindowSection.cf4437a2f7', 'ANSI black color')
      ),
      colorOverrideRow(
        'red',
        () => translate('auto.components.settings.TerminalWindowSection.3a78f30b50', 'Red'),
        () =>
          translate('auto.components.settings.TerminalWindowSection.b41270f5ca', 'ANSI red color')
      ),
      colorOverrideRow(
        'green',
        () => translate('auto.components.settings.TerminalWindowSection.8f2092b315', 'Green'),
        () =>
          translate('auto.components.settings.TerminalWindowSection.8a673d4206', 'ANSI green color')
      ),
      colorOverrideRow(
        'yellow',
        () => translate('auto.components.settings.TerminalWindowSection.bb516de873', 'Yellow'),
        () =>
          translate(
            'auto.components.settings.TerminalWindowSection.09c1c6b096',
            'ANSI yellow color'
          )
      ),
      colorOverrideRow(
        'blue',
        () => translate('auto.components.settings.TerminalWindowSection.292a4c7316', 'Blue'),
        () =>
          translate('auto.components.settings.TerminalWindowSection.9635a71c51', 'ANSI blue color')
      ),
      colorOverrideRow(
        'magenta',
        () => translate('auto.components.settings.TerminalWindowSection.d5e92fcd94', 'Magenta'),
        () =>
          translate(
            'auto.components.settings.TerminalWindowSection.1705318506',
            'ANSI magenta color'
          )
      ),
      colorOverrideRow(
        'cyan',
        () => translate('auto.components.settings.TerminalWindowSection.fb8bb4eb1f', 'Cyan'),
        () =>
          translate('auto.components.settings.TerminalWindowSection.bd4c759327', 'ANSI cyan color')
      ),
      colorOverrideRow(
        'white',
        () => translate('auto.components.settings.TerminalWindowSection.0cb4459fb8', 'White'),
        () =>
          translate('auto.components.settings.TerminalWindowSection.28846b1ca6', 'ANSI white color')
      )
    ]
  },
  {
    get label() {
      return translate('auto.components.settings.TerminalWindowSection.9881daf4f5', 'ANSI bright')
    },
    keys: [
      colorOverrideRow(
        'brightBlack',
        () =>
          translate('auto.components.settings.TerminalWindowSection.f5bda64f57', 'Bright black'),
        () =>
          translate(
            'auto.components.settings.TerminalWindowSection.f30c492769',
            'ANSI bright black color'
          )
      ),
      colorOverrideRow(
        'brightRed',
        () => translate('auto.components.settings.TerminalWindowSection.c863ae6b57', 'Bright red'),
        () =>
          translate(
            'auto.components.settings.TerminalWindowSection.667de68863',
            'ANSI bright red color'
          )
      ),
      colorOverrideRow(
        'brightGreen',
        () =>
          translate('auto.components.settings.TerminalWindowSection.93e2bff3ed', 'Bright green'),
        () =>
          translate(
            'auto.components.settings.TerminalWindowSection.0ffb02f921',
            'ANSI bright green color'
          )
      ),
      colorOverrideRow(
        'brightYellow',
        () =>
          translate('auto.components.settings.TerminalWindowSection.0451b1e684', 'Bright yellow'),
        () =>
          translate(
            'auto.components.settings.TerminalWindowSection.e2ef5f4ab7',
            'ANSI bright yellow color'
          )
      ),
      colorOverrideRow(
        'brightBlue',
        () => translate('auto.components.settings.TerminalWindowSection.8a4b23b3c4', 'Bright blue'),
        () =>
          translate(
            'auto.components.settings.TerminalWindowSection.bef6c0f6bf',
            'ANSI bright blue color'
          )
      ),
      colorOverrideRow(
        'brightMagenta',
        () =>
          translate('auto.components.settings.TerminalWindowSection.2b813ceecc', 'Bright magenta'),
        () =>
          translate(
            'auto.components.settings.TerminalWindowSection.fe4d89ef85',
            'ANSI bright magenta color'
          )
      ),
      colorOverrideRow(
        'brightCyan',
        () => translate('auto.components.settings.TerminalWindowSection.db0a91c623', 'Bright cyan'),
        () =>
          translate(
            'auto.components.settings.TerminalWindowSection.1601140f03',
            'ANSI bright cyan color'
          )
      ),
      colorOverrideRow(
        'brightWhite',
        () =>
          translate('auto.components.settings.TerminalWindowSection.2e5ea3f11b', 'Bright white'),
        () =>
          translate(
            'auto.components.settings.TerminalWindowSection.42e01a6055',
            'ANSI bright white color'
          )
      )
    ]
  }
]
