import { ChevronRight, Heading1, Heading2, Heading3, Heading4, Heading5 } from 'lucide-react'
import { translate } from '@/i18n/i18n'
import {
  icon,
  insertToggle,
  localizedSlashCommand,
  type SlashCommand
} from './rich-markdown-slash-command-primitives'

type HeadingLevel = 1 | 2 | 3 | 4 | 5
type LocalizedHeadingText = () => string

function headingCommand(
  level: HeadingLevel,
  glyph: Parameters<typeof icon>[0],
  label: LocalizedHeadingText,
  description: LocalizedHeadingText
): SlashCommand {
  return localizedSlashCommand({
    id: `heading-${level}`,
    label,
    aliases: level === 1 ? ['h1', 'title'] : [`h${level}`],
    icon: icon(glyph),
    group: 'Headings',
    description,
    run: (editor) => {
      // setHeading keeps repeated slash commands idempotent.
      editor.chain().focus().setHeading({ level }).run()
    }
  })
}

function toggleHeadingCommand(
  level: HeadingLevel,
  label: LocalizedHeadingText,
  description: LocalizedHeadingText
): SlashCommand {
  const id = `toggle-h${level}` as const
  const variant = `heading-${level}` as const
  return localizedSlashCommand({
    id,
    label,
    aliases: level === 1 ? [id, 'toggle heading', 'details heading', 'collapse heading'] : [id],
    icon: icon(ChevronRight),
    group: 'Toggle headings',
    description,
    run: (editor) => {
      insertToggle(editor, variant)
    }
  })
}

export const headingSlashCommands: SlashCommand[] = [
  headingCommand(
    1,
    Heading1,
    () => translate('auto.components.editor.rich.markdown.slash.commands.e66e7f04c6', 'Heading 1'),
    () =>
      translate(
        'auto.components.editor.rich.markdown.slash.commands.570611864e',
        'Large section heading.'
      )
  ),
  headingCommand(
    2,
    Heading2,
    () => translate('auto.components.editor.rich.markdown.slash.commands.c209a116b7', 'Heading 2'),
    () =>
      translate(
        'auto.components.editor.rich.markdown.slash.commands.45cf7ceb3f',
        'Medium section heading.'
      )
  ),
  headingCommand(
    3,
    Heading3,
    () => translate('auto.components.editor.rich.markdown.slash.commands.30566ee962', 'Heading 3'),
    () =>
      translate(
        'auto.components.editor.rich.markdown.slash.commands.4920740259',
        'Small section heading.'
      )
  ),
  headingCommand(
    4,
    Heading4,
    () => translate('auto.components.editor.rich.markdown.slash.commands.5f9a0ed7c4', 'Heading 4'),
    () =>
      translate(
        'auto.components.editor.rich.markdown.slash.commands.01a71dbbdd',
        'Nested section heading.'
      )
  ),
  headingCommand(
    5,
    Heading5,
    () => translate('auto.components.editor.rich.markdown.slash.commands.8440fa4acf', 'Heading 5'),
    () =>
      translate(
        'auto.components.editor.rich.markdown.slash.commands.b287b93c66',
        'Deep section heading.'
      )
  ),
  // Group plain and toggle headings separately for easier scanning.
  toggleHeadingCommand(
    1,
    () => translate('auto.components.editor.rich.markdown.slash.commands.41482b15ce', 'Toggle H1'),
    () =>
      translate(
        'auto.components.editor.rich.markdown.slash.commands.3294a2c0cc',
        'Create a collapsible section with a large heading summary.'
      )
  ),
  toggleHeadingCommand(
    2,
    () => translate('auto.components.editor.rich.markdown.slash.commands.7a2c1f9b04', 'Toggle H2'),
    () =>
      translate(
        'auto.components.editor.rich.markdown.slash.commands.b3e5d8a1c6',
        'Create a collapsible section with a medium heading summary.'
      )
  ),
  toggleHeadingCommand(
    3,
    () => translate('auto.components.editor.rich.markdown.slash.commands.2f9d6b4e10', 'Toggle H3'),
    () =>
      translate(
        'auto.components.editor.rich.markdown.slash.commands.8c1a3e7d52',
        'Create a collapsible section with a small heading summary.'
      )
  ),
  toggleHeadingCommand(
    4,
    () => translate('auto.components.editor.rich.markdown.slash.commands.5e0b9c2a71', 'Toggle H4'),
    () =>
      translate(
        'auto.components.editor.rich.markdown.slash.commands.d4f16a8b39',
        'Create a collapsible section with a nested heading summary.'
      )
  ),
  toggleHeadingCommand(
    5,
    () => translate('auto.components.editor.rich.markdown.slash.commands.21d8c463e5', 'Toggle H5'),
    () =>
      translate(
        'auto.components.editor.rich.markdown.slash.commands.dc239b41ad',
        'Create a collapsible section with a deep heading summary.'
      )
  )
]
