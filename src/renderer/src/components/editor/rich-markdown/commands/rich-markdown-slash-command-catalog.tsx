import {
  ChevronRight,
  ImageIcon,
  List,
  ListOrdered,
  Quote,
  Sigma,
  Table2,
  Workflow
} from 'lucide-react'
import { translate } from '@/i18n/i18n'

import {
  icon,
  insertCodeBlock,
  insertTextWithSelection,
  insertToggle,
  localizedSlashCommand,
  textIcon,
  type SlashCommand
} from './rich-markdown-slash-command-primitives'
import { headingSlashCommands } from './rich-markdown-heading-slash-commands'

export const slashCommands: SlashCommand[] = [
  ...headingSlashCommands,
  localizedSlashCommand({
    id: 'blockquote',
    label: () =>
      translate('auto.components.editor.rich.markdown.slash.commands.c4c775778b', 'Quote'),
    aliases: ['quote', 'blockquote'],
    icon: icon(Quote),
    group: 'Basic blocks',
    description: () =>
      translate(
        'auto.components.editor.rich.markdown.slash.commands.6a3def14de',
        'Insert a blockquote.'
      ),
    run: (editor) => {
      editor.chain().focus().toggleBlockquote().run()
    }
  }),
  localizedSlashCommand({
    id: 'ordered-list',
    label: () =>
      translate('auto.components.editor.rich.markdown.slash.commands.ed4cf0ebce', 'Numbered List'),
    aliases: ['ordered', 'ol', 'numbered'],
    icon: icon(ListOrdered),
    group: 'Basic blocks',
    description: () =>
      translate(
        'auto.components.editor.rich.markdown.slash.commands.8e00aba296',
        'Create an ordered list.'
      ),
    run: (editor) => {
      editor.chain().focus().toggleOrderedList().run()
    }
  }),
  localizedSlashCommand({
    id: 'bullet-list',
    label: () =>
      translate('auto.components.editor.rich.markdown.slash.commands.56ff3237e7', 'Bullet List'),
    aliases: ['bullet', 'ul', 'list'],
    icon: icon(List),
    group: 'Basic blocks',
    description: () =>
      translate(
        'auto.components.editor.rich.markdown.slash.commands.c9b9e826b8',
        'Create an unordered list.'
      ),
    run: (editor) => {
      editor.chain().focus().toggleBulletList().run()
    }
  }),
  localizedSlashCommand({
    id: 'task-list',
    label: () =>
      translate('auto.components.editor.rich.markdown.slash.commands.d0d2cdfbdb', 'Check List'),
    aliases: ['todo', 'task', 'checkbox'],
    icon: icon(List),
    group: 'Basic blocks',
    description: () =>
      translate(
        'auto.components.editor.rich.markdown.slash.commands.d766f44867',
        'Create a checklist.'
      ),
    run: (editor) => {
      editor.chain().focus().toggleTaskList().run()
    }
  }),
  localizedSlashCommand({
    id: 'text',
    label: () =>
      translate('auto.components.editor.rich.markdown.slash.commands.58abdb9d41', 'Paragraph'),
    aliases: ['paragraph', 'plain'],
    icon: icon(List),
    group: 'Basic blocks',
    description: () =>
      translate(
        'auto.components.editor.rich.markdown.slash.commands.9a7fe896dc',
        'Start a normal paragraph.'
      ),
    run: (editor) => {
      editor.chain().focus().setParagraph().run()
    }
  }),
  localizedSlashCommand({
    id: 'toggle-text',
    label: () =>
      translate('auto.components.editor.rich.markdown.slash.commands.f82c78a2ee', 'Toggle Text'),
    aliases: ['toggle', 'details', 'collapse', 'toggle-text'],
    icon: icon(ChevronRight),
    group: 'Basic blocks',
    description: () =>
      translate(
        'auto.components.editor.rich.markdown.slash.commands.972ef9aeea',
        'Create a collapsible text section.'
      ),
    run: (editor) => {
      insertToggle(editor)
    }
  }),
  localizedSlashCommand({
    id: 'code-block',
    label: () =>
      translate('auto.components.editor.rich.markdown.slash.commands.624b50cf25', 'Code Block'),
    aliases: ['code', 'snippet'],
    icon: icon(List),
    group: 'Basic blocks',
    description: () =>
      translate(
        'auto.components.editor.rich.markdown.slash.commands.89e327e054',
        'Insert a fenced code block.'
      ),
    run: (editor) => {
      editor.chain().focus().toggleCodeBlock().run()
    }
  }),
  localizedSlashCommand({
    id: 'divider',
    label: () =>
      translate('auto.components.editor.rich.markdown.slash.commands.ae8377cf6b', 'Divider'),
    aliases: ['divider', 'rule', 'hr'],
    icon: icon(List),
    group: 'Basic blocks',
    description: () =>
      translate(
        'auto.components.editor.rich.markdown.slash.commands.fae45ef4d3',
        'Insert a horizontal rule.'
      ),
    run: (editor) => {
      editor.chain().focus().setHorizontalRule().run()
    }
  }),
  localizedSlashCommand({
    id: 'table',
    label: () =>
      translate('auto.components.editor.rich.markdown.slash.commands.19ea597868', 'Table'),
    aliases: ['grid', 'columns', 'rows'],
    icon: icon(Table2),
    group: 'Advanced',
    description: () =>
      translate(
        'auto.components.editor.rich.markdown.slash.commands.67faab829b',
        'Insert a 3x3 markdown table.'
      ),
    run: (editor) => {
      editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()
    }
  }),
  localizedSlashCommand({
    id: 'mermaid',
    label: () =>
      translate(
        'auto.components.editor.rich.markdown.slash.commands.e516d3f6e3',
        'Mermaid Diagram'
      ),
    aliases: ['diagram', 'flowchart', 'chart', 'graph'],
    icon: icon(Workflow),
    group: 'Advanced',
    description: () =>
      translate(
        'auto.components.editor.rich.markdown.slash.commands.0ed9a7b38c',
        'Insert a Mermaid fenced block.'
      ),
    run: (editor) => {
      insertCodeBlock(editor, 'mermaid', 'graph TD\n  A[Start] --> B[End]')
    }
  }),
  localizedSlashCommand({
    id: 'inline-math',
    label: () =>
      translate('auto.components.editor.rich.markdown.slash.commands.2bf5544faf', 'Inline Math'),
    aliases: ['math', 'latex', 'equation', 'formula'],
    icon: icon(Sigma),
    group: 'Advanced',
    description: () =>
      translate(
        'auto.components.editor.rich.markdown.slash.commands.565907cf7a',
        'Insert inline LaTeX math.'
      ),
    run: (editor) => {
      editor.commands.insertInlineMath({ latex: 'x' })
    }
  }),
  localizedSlashCommand({
    id: 'math-block',
    label: () =>
      translate('auto.components.editor.rich.markdown.slash.commands.6993a38ad1', 'Math Block'),
    aliases: ['display math', 'latex block', 'equation block'],
    icon: icon(Sigma),
    group: 'Advanced',
    description: () =>
      translate(
        'auto.components.editor.rich.markdown.slash.commands.ae7d0f3f37',
        'Insert display LaTeX math.'
      ),
    run: (editor) => {
      editor.commands.insertBlockMath({ latex: 'x' })
    }
  }),
  localizedSlashCommand({
    id: 'image',
    label: () =>
      translate('auto.components.editor.rich.markdown.slash.commands.572be8e524', 'Image'),
    aliases: ['image', 'img'],
    icon: icon(ImageIcon),
    group: 'Media',
    description: () =>
      translate(
        'auto.components.editor.rich.markdown.slash.commands.3324eb391a',
        'Insert an image from your computer.'
      ),
    // Electron lacks window.prompt; the editor owns the image input/picker flow.
    run: (editor) => {
      editor.chain().focus().run()
    }
  }),
  localizedSlashCommand({
    id: 'emoji',
    label: () =>
      translate('auto.components.editor.rich.markdown.slash.commands.8a30cbaeca', 'Emoji'),
    aliases: ['smile', 'reaction', 'icon'],
    icon: textIcon('🙂'),
    group: 'Others',
    description: () =>
      translate(
        'auto.components.editor.rich.markdown.slash.commands.07e1b32396',
        'Insert a plain Unicode emoji.'
      ),
    run: (editor) => {
      insertTextWithSelection(editor, '🙂')
    }
  })
]
